from flask import Blueprint, request, redirect, url_for, session, jsonify, current_app, render_template, Response
from apps.tool.Mysql import Mysql
from apps.tool.security import (hash_password, verify_password, is_login_locked,
                                record_login_failure, clear_login_failures)
from apps.tool.captcha import issue_captcha, check_captcha
from functools import wraps
from apps.music import get_songs_detail
import re
import time
import datetime as _dt

# 歌曲详情内存缓存：{song_id: (detail, cached_at)}
# 播放历史页每次打开都需要歌曲名/歌手/封面，这些信息基本不变，
# 缓存后重复切页不再实时调用网易云 API（外部接口慢时页面会一直转圈）
_song_detail_cache = {}
_SONG_DETAIL_CACHE_TTL = 3600  # 秒
_SONG_DETAIL_CACHE_MAX = 5000  # 缓存条目上限，超出时清理过期/最旧条目


def _cleanup_song_detail_cache():
    """缓存超限时清理过期与最旧条目"""
    now_ts = time.time()
    if len(_song_detail_cache) <= _SONG_DETAIL_CACHE_MAX:
        return
    expired = [k for k, (_, t) in _song_detail_cache.items()
               if now_ts - t >= _SONG_DETAIL_CACHE_TTL]
    for k in expired:
        _song_detail_cache.pop(k, None)
    while len(_song_detail_cache) > _SONG_DETAIL_CACHE_MAX:
        oldest = min(_song_detail_cache, key=lambda k: _song_detail_cache[k][1])
        _song_detail_cache.pop(oldest, None)


def _format_play_time(value):
    """
    格式化播放时间为本地时间字符串（YYYY-MM-DD HH:MM:SS）。
    Flask 默认把 naive datetime 序列化为 RFC1123 并贴上 GMT 标签，
    前端 new Date(...) 会按 UTC 解析，导致时间偏移、相对时间显示错误
    （如全部显示"刚刚"）。这里显式输出无时区歧义的字符串。
    """
    if isinstance(value, _dt.datetime):
        return value.strftime('%Y-%m-%d %H:%M:%S')
    return value


# 登录验证装饰器
def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            return redirect(url_for('index', page_name='login'))
        return f(*args, **kwargs)

    return decorated_function




# 注册蓝图
user = Blueprint('user', __name__, url_prefix='/user')

# 用户输入验证函数（增强防注入）
def validate_user_input(username, password, confirm_password=None):
    """验证用户输入"""
    # 用户名和密码不能同时为空
    if not username and not password:
        return '用户名和密码不能同时为空'

    # 验证用户名（如果提供了）
    if username:
        # 检测非法字符，防止注入
        if re.search(r'[<>"\'%;()&+\\\/\[\]{}*\?\|^~`]', username):
            return '用户名包含非法字符'

        if len(username) < 3 or len(username) > 20:
            return '用户名长度应在3-20个字符之间'

    # 验证密码（如果提供了）
    if password:
        if len(password) < 6 or len(password) > 20:
            return '密码长度应在6-20个字符之间'

        if confirm_password and password != confirm_password:
            return '两次输入的密码不一致'

    return None


def _captcha_from_request() -> str:
    """从表单或 JSON 中取验证码输入。"""
    if request.is_json:
        data = request.get_json(silent=True) or {}
        return str(data.get('captcha', '') or '').strip()
    return request.form.get('captcha', '').strip()


# 登录/注册页验证码图片（SVG）
@user.route('/captcha')
def captcha_image():
    """返回自绘验证码；答案存在 session 里，一次性使用。"""
    svg = issue_captcha()
    response = Response(svg, mimetype='image/svg+xml')
    response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    return response

# 登录接口
@user.route('/login', methods=['POST'])
def login():
    # 统一获取用户名和密码，同时支持JSON和表单格式
    if request.is_json:
        data = request.get_json()
        username = data.get('username', '').strip()
        password = data.get('password', '').strip()
    else:
        username = request.form.get('username', '').strip()
        password = request.form.get('password', '').strip()

    # 记录收到的表单数据
    current_app.logger.info(f"登录请求 - 用户名: '{username}', 密码长度: {len(password)}")

    # 使用统一验证函数
    error = validate_user_input(username, password)
    if error:
        current_app.logger.info(f"登录验证失败 - 错误信息: {error}")
        return jsonify({'message': error}), 400

    # 验证码校验（一次性、带时效）
    if not check_captcha(_captcha_from_request()):
        current_app.logger.info(f"登录验证码错误 - 用户名: '{username}'")
        return jsonify({'message': '验证码错误或已过期，请刷新后重试'}), 400

    # 登录失败限速检查
    locked = is_login_locked(username)
    if locked > 0:
        current_app.logger.warning(f"登录被限速 - 用户名: {username}, 剩余{locked}秒")
        return jsonify({'message': '失败次数过多，请稍后再试'}), 429

    try:
        with Mysql() as mysql:
            # 一次查询取出用户与密码哈希
            user_rows = mysql.sql(
                "SELECT id, username, status, password, netease_user_id, is_admin FROM user WHERE username=%s AND deleted=0",
                [username]
            )

            if not isinstance(user_rows, list) or len(user_rows) == 0:
                current_app.logger.warning(f"用户登录失败 - 用户名或密码错误: {username}")
                record_login_failure(username)
                return jsonify({'message': '用户名或密码错误'}), 401

            user = user_rows[0]

            # 校验密码（兼容存量 SHA-256，命中后自动升级为 scrypt）
            ok, upgraded_hash = verify_password(user.get('password'), password)
            if not ok:
                current_app.logger.warning(f"用户登录失败 - 用户名或密码错误: {username}")
                record_login_failure(username)
                return jsonify({'message': '用户名或密码错误'}), 401

            clear_login_failures(username)

            # 检查用户状态是否正常
            if user['status'] != 0:
                current_app.logger.warning(f"用户登录失败 - 账号已被禁用: {username}")
                return jsonify({'message': '用户名或密码错误'}), 401

            # 存量旧哈希账号：静默升级为 scrypt
            if upgraded_hash:
                mysql.sql("UPDATE user SET password=%s WHERE id=%s", [upgraded_hash, user['id']])

            # 设置用户会话
            current_app.logger.info(f"用户登录成功: {username}")
            session.permanent = True  # 启用持久化session
            session['user_id'] = user['id']
            session['username'] = user['username']
            session['netease_user_id'] = user['netease_user_id']
            session['is_admin'] = user['is_admin']
            return jsonify({'message': '登录成功'}), 200

    except Exception as e:
        # 记录详细错误日志
        current_app.logger.error(f"登录错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500


# 管理员登录接口
# 注册接口
@user.route('/register', methods=['POST'])
def register():
    # 统一获取注册信息，同时支持JSON和表单格式
    if request.is_json:
        data = request.get_json()
        username = data.get('username', '').strip()
        password = data.get('password', '').strip()
        confirm_password = data.get('confirm_password', '').strip()
    else:
        username = request.form.get('username', '').strip()
        password = request.form.get('password', '').strip()
        confirm_password = request.form.get('confirm_password', '').strip()

    # 使用统一验证函数
    error = validate_user_input(username, password, confirm_password)
    if error:
        return jsonify({'message': error}), 400

    # 验证码校验（一次性、带时效）
    if not check_captcha(_captcha_from_request()):
        return jsonify({'message': '验证码错误或已过期，请刷新后重试'}), 400

    try:
        with Mysql() as mysql:
            # 检查用户名是否已存在，考虑逻辑删除和用户状态
            existing_user = mysql.sql(
                "SELECT id FROM user WHERE username=%s AND deleted=0 AND status=0",
                [username]
            )

            if isinstance(existing_user, list) and len(existing_user) > 0:
                return jsonify({'message': '用户名已存在'}), 400

            # 插入新用户
            hashed_password = hash_password(password)
            result = mysql.sql(
                "INSERT INTO user (username, password) VALUES (%s, %s)",
                [username, hashed_password]
            )

            if isinstance(result, tuple) and result[0] is not None and result[0] > 0:
                return jsonify({'message': '注册成功，请登录'}), 200
            else:
                return jsonify({'message': '注册失败，请重试'}), 500

    except Exception as e:
        current_app.logger.error(f"注册错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500


# 注销接口
@user.route('/logout')
@login_required
def logout():
    session.clear()
    return redirect(url_for('index'))

# 修改个人信息页面
@user.route('/edit_profile')
@login_required
def edit_profile():
    try:
        user_id = session.get('user_id')
        with Mysql() as mysql:
            # 获取当前用户信息
            user_info = mysql.sql("SELECT username, netease_user_id FROM user WHERE id = %s", [user_id])
            if user_info and isinstance(user_info, list) and len(user_info) > 0:
                username = user_info[0].get('username', '')
                netease_user_id = user_info[0].get('netease_user_id', '')
                return render_template('user/edit_profile.html', username=username, netease_user_id=netease_user_id)
    except Exception as e:
        current_app.logger.error(f"获取用户信息失败: {e}")
    return render_template('user/edit_profile.html')

# 创建歌单接口
@user.route('/create_playlist', methods=['POST'])
@login_required
def create_playlist():
    """
    创建歌单
    POST参数: name (歌单名称), cover_url (歌单封面), description (歌单描述)
    """
    try:
        user_id = session.get('user_id')
        
        # 检查用户是否已登录（虽然有@login_required装饰器，但为了安全起见再次检查）
        if user_id is None:
            return jsonify({'message': '用户未登录'}), 401
        
        # 添加详细日志记录接收到的数据
        
        # 尝试获取JSON数据，如果没有则尝试从表单获取
        data = request.json or {}
        if not data:
            data = dict(request.form)
        
        # 获取参数并验证
        name = data.get('name', '')
        # 确保name是字符串类型
        if not isinstance(name, str):
            name = str(name)
        name = name.strip()
        
        if not name:
            return jsonify({'message': '歌单名称不能为空'}), 400
        
        if len(name) > 100:
            return jsonify({'message': '歌单名称长度不能超过100个字符'}), 400
        
        # 获取cover_url，不再限制长度（数据库已修改为TEXT类型）
        cover_url = data.get('cover_url', '')
        # 确保cover_url是字符串类型
        if not isinstance(cover_url, str):
            cover_url = str(cover_url)
        
        description = data.get('description', '')
        # 确保description是字符串类型
        if not isinstance(description, str):
            description = str(description)
        
        # 创建歌单
        with Mysql() as mysql:
            # 检查用户是否已存在同名歌单，添加逻辑删除条件
            existing = mysql.sql(
                "SELECT id FROM playlist WHERE user_id = %s AND name = %s AND deleted=0",
                [user_id, name]
            )
            
            if existing is not None and isinstance(existing, list) and existing:
                return jsonify({'message': '歌单名称已存在'}), 400
            
            # 插入新歌单
            result = mysql.sql(
                "INSERT INTO playlist (user_id, name, cover_url, description) VALUES (%s, %s, %s, %s)",
                [user_id, name, cover_url, description]
            )
            
            # 简化成功条件判断 - mysql.update返回 (影响行数, 自增ID)
            current_app.logger.info(f"插入结果: {result}, 类型: {type(result)}")
            
            # 检查是否成功插入（影响行数>0）
            if result is not None and isinstance(result, tuple) and len(result) >= 1 and result[0] is not None and result[0] > 0:
                # 使用mysql工具类返回的rowid作为歌单ID
                playlist_id = result[1] if len(result) > 1 and result[1] is not None else None
                
                # 如果没有获取到rowid，再尝试通过LAST_INSERT_ID()获取
                if playlist_id is None:
                    last_id_result = mysql.sql("SELECT LAST_INSERT_ID() as id")
                    if isinstance(last_id_result, list) and last_id_result and 'id' in last_id_result[0]:
                        playlist_id = last_id_result[0]['id']
                    else:
                        current_app.logger.error("获取新创建的歌单ID失败")
                        return jsonify({'message': '歌单创建失败：无法获取歌单ID'}), 500
                
                current_app.logger.info(f"用户 {user_id} 创建歌单成功: {name} (ID: {playlist_id})")
                return jsonify({
                    'message': '歌单创建成功',
                    'playlist_id': playlist_id
                }), 200
            else:
                return jsonify({'message': '歌单创建失败'}), 500
                
    except Exception as e:
        current_app.logger.error(f"创建歌单错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500

# 获取歌单列表接口
@user.route('/playlists', methods=['GET'])
@login_required
def get_playlists():
    """
    获取用户的所有歌单列表
    """
    try:
        user_id = session.get('user_id')
        
        with Mysql() as mysql:
            # 查询用户的所有歌单，添加逻辑删除条件
            playlists = mysql.sql(
                """
                SELECT p.id, p.name, p.cover_url, p.description, p.create_time, p.update_time,
                       COUNT(ps.song_id) as song_count
                FROM playlist p
                LEFT JOIN playlist_song ps ON p.id = ps.playlist_id
                WHERE p.user_id = %s AND p.deleted=0
                GROUP BY p.id
                ORDER BY p.create_time DESC
                """,
                [user_id]
            )
            
            current_app.logger.info(f"用户 {user_id} 获取歌单列表成功")
            return jsonify({
                'playlists': playlists,
                'total': len(playlists)
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"获取歌单列表错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500

# 获取歌单详情接口
@user.route('/playlist/<int:playlist_id>', methods=['GET'])
@login_required
def get_playlist_detail(playlist_id):
    """
    获取歌单详情，包括歌单中的歌曲
    """
    try:
        user_id = session.get('user_id')
        
        with Mysql() as mysql:
            # 首先检查歌单是否存在且属于当前用户，添加逻辑删除条件
            playlist = mysql.sql(
                "SELECT id, name, cover_url, description, create_time, update_time FROM playlist WHERE id = %s AND user_id = %s AND deleted=0",
                [playlist_id, user_id]
            )
            
            if not (isinstance(playlist, list) and playlist):
                return jsonify({'message': '歌单不存在或无权访问'}), 404
            
            # 获取歌单中的歌曲
            songs = mysql.sql(
                """
                SELECT ps.song_id, ps.add_time
                FROM playlist_song ps
                WHERE ps.playlist_id = %s
                ORDER BY ps.add_time DESC
                """,
                [playlist_id]
            )
            
            # 批量获取歌曲详情（优化性能）
            enriched_songs = []
            try:
                # 如果没有歌曲，直接返回空列表
                if not songs:
                    enriched_songs = []
                else:
                    # 提取所有歌曲ID
                    song_ids = [song_info['song_id'] for song_info in songs]
                    # 一次性请求所有歌曲详情
                    all_song_details = {}
                    
                    # 直接使用所有song_ids请求歌曲详情
                    batch_result = get_songs_detail(song_ids)
                    
                    if batch_result.get('code') == 200 and batch_result.get('songs'):
                        # 将结果存入字典，以song_id为key
                        for song in batch_result['songs']:
                            if song:
                                all_song_details[song.get('id')] = song
                    
                    # 构建返回结果，保持原有顺序
                    for song_info in songs:
                        song_id = song_info['song_id']
                        # 查找是否有该歌曲的详情
                        song = all_song_details.get(song_id)
                        
                        if song:
                            # 有详情时构建丰富的歌曲信息
                            enriched_song = {
                                'song_id': song_id,
                                'add_time': song_info['add_time'],
                                'name': song.get('name', '未知歌曲'),
                                'artist': '/'.join([ar.get('name', '') for ar in song.get('ar', []) if ar.get('name')]),
                                'cover_url': song.get('al', {}).get('picUrl', ''),
                                'album': song.get('al', {}).get('name', '未知专辑')
                            }
                        else:
                            # 没有详情时使用基本信息
                            enriched_song = {
                                'song_id': song_id,
                                'add_time': song_info['add_time'],
                                'name': f'歌曲ID: {song_id}',
                                'artist': '未知歌手',
                                'cover_url': '',
                                'album': '未知专辑'
                            }
                        
                        enriched_songs.append(enriched_song)
                        
            except Exception as e:
                current_app.logger.error(f"批量获取歌曲详情失败: {str(e)}")
                # 出错时构建基本信息的歌曲列表
                enriched_songs = [
                    {
                        'song_id': song_info['song_id'],
                        'add_time': song_info['add_time'],
                        'name': f'歌曲ID: {song_info["song_id"]}',
                        'artist': '未知歌手',
                        'cover_url': '',
                        'album': '未知专辑'
                    }
                    for song_info in songs
                ]
            
            current_app.logger.info(f"用户 {user_id} 获取歌单详情成功: ID {playlist_id}")
            return jsonify({
                'playlist': playlist[0],
                'songs': enriched_songs,
                'song_count': len(enriched_songs)
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"获取歌单详情错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500

# 添加歌曲到歌单接口
@user.route('/playlist/<int:playlist_id>/add_song', methods=['POST'])
@login_required
def add_song_to_playlist(playlist_id):
    """
    添加歌曲到歌单
    POST参数: song_id (歌曲ID)
    """
    try:
        user_id = session.get('user_id')
        data = request.json or {}
        
        # 获取歌曲ID并验证
        song_id = data.get('song_id')
        if not song_id:
            return jsonify({'message': '歌曲ID不能为空'}), 400
        
        try:
            song_id = int(song_id)
            # 限制song_id的范围，确保不会超出MySQL BIGINT类型的范围
            if song_id < -9223372036854775808 or song_id > 9223372036854775807:
                return jsonify({'message': '歌曲ID超出有效范围'}), 400
        except ValueError:
            return jsonify({'message': '歌曲ID格式错误'}), 400
        
        with Mysql() as mysql:
            # 权限以数据库为准，避免降权/封禁后旧 session 仍可越权
            current_user = mysql.sql(
                "SELECT is_admin FROM user WHERE id = %s AND deleted = 0 AND status = 0",
                [user_id]
            )
            is_admin = bool(current_user and current_user[0].get('is_admin'))

            # 首先检查歌单是否存在，根据用户权限决定是否检查归属
            if is_admin:
                # 管理员可以修改任意歌单
                playlist = mysql.sql(
                    "SELECT id FROM playlist WHERE id = %s AND deleted=0",
                    [playlist_id]
                )
            else:
                # 普通用户只能修改自己的歌单
                playlist = mysql.sql(
                    "SELECT id FROM playlist WHERE id = %s AND user_id = %s AND deleted=0",
                    [playlist_id, user_id]
                )
            
            if not (isinstance(playlist, list) and playlist):
                return jsonify({'message': '歌单不存在或无权访问'}), 404
            
            # 检查歌曲是否已在歌单中
            existing = mysql.sql(
                "SELECT id FROM playlist_song WHERE playlist_id = %s AND song_id = %s",
                [playlist_id, song_id]
            )
            
            if isinstance(existing, list) and existing:
                return jsonify({'message': '歌曲已在歌单中'}), 400
            
            # 添加歌曲到歌单
            result = mysql.sql(
                "INSERT INTO playlist_song (playlist_id, song_id) VALUES (%s, %s)",
                [playlist_id, song_id]
            )
            
            if isinstance(result, tuple) and result[0] is not None and result[0] > 0:
                # 更新歌单的更新时间
                mysql.sql(
                    "UPDATE playlist SET update_time = CURRENT_TIMESTAMP WHERE id = %s",
                    [playlist_id]
                )
                
                current_app.logger.info(f"用户 {user_id} 添加歌曲 {song_id} 到歌单 {playlist_id} 成功")
                return jsonify({'message': '歌曲添加成功'}), 200
            else:
                return jsonify({'message': '歌曲添加失败'}), 500
                
    except Exception as e:
        current_app.logger.error(f"添加歌曲到歌单错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500

# 批量添加歌曲到歌单接口（一键转存用）
@user.route('/playlist/<int:playlist_id>/add_songs', methods=['POST'])
@login_required
def add_songs_to_playlist(playlist_id):
    """
    批量添加歌曲到歌单
    POST参数: song_ids (歌曲ID数组)
    单次请求完成全部添加：多值 INSERT IGNORE 借助 UNIQUE(playlist_id, song_id)
    跳过重复歌曲，避免前端循环调用单首接口
    """
    try:
        user_id = session.get('user_id')
        data = request.json or {}

        raw_ids = data.get('song_ids')
        if not isinstance(raw_ids, list) or not raw_ids:
            return jsonify({'message': 'song_ids不能为空'}), 400
        if len(raw_ids) > 2000:
            return jsonify({'message': '单次最多添加2000首歌曲'}), 400

        # 清洗：转 int、去重、过滤非法值（重复只算一次，返回 total 为清洗后的数量）
        song_ids = []
        seen = set()
        for sid in raw_ids:
            try:
                sid_int = int(sid)
            except (ValueError, TypeError):
                continue
            if sid_int <= 0 or sid_int in seen:
                continue
            seen.add(sid_int)
            song_ids.append(sid_int)

        if not song_ids:
            return jsonify({'message': '没有有效的歌曲ID'}), 400

        with Mysql() as mysql:
            # 歌单归属校验（与单首接口一致：管理员可操作任意歌单）
            is_admin = session.get('is_admin', 0)
            if is_admin:
                playlist = mysql.sql(
                    "SELECT id FROM playlist WHERE id = %s AND deleted=0",
                    [playlist_id]
                )
            else:
                playlist = mysql.sql(
                    "SELECT id FROM playlist WHERE id = %s AND user_id = %s AND deleted=0",
                    [playlist_id, user_id]
                )

            if not (isinstance(playlist, list) and playlist):
                return jsonify({'message': '歌单不存在或无权访问'}), 404

            # 多值批量插入，每条 SQL 最多 500 行，避免超大语句
            added = 0
            CHUNK = 500
            for i in range(0, len(song_ids), CHUNK):
                chunk = song_ids[i:i + CHUNK]
                values_sql = ",".join(["(%s, %s)"] * len(chunk))
                params = []
                for sid in chunk:
                    params.extend([playlist_id, sid])
                result = mysql.sql(
                    f"INSERT IGNORE INTO playlist_song (playlist_id, song_id) VALUES {values_sql}",
                    params
                )
                affected = result[0] if isinstance(result, tuple) and result[0] is not None else 0
                if affected > 0:
                    added += affected

            if added > 0:
                mysql.sql(
                    "UPDATE playlist SET update_time = CURRENT_TIMESTAMP WHERE id = %s",
                    [playlist_id]
                )

            current_app.logger.info(
                f"用户 {user_id} 批量添加歌曲到歌单 {playlist_id}: 新增 {added}/{len(song_ids)}"
            )
            return jsonify({
                'message': '批量添加完成',
                'added': added,
                'total': len(song_ids)
            }), 200

    except Exception as e:
        current_app.logger.error(f"批量添加歌曲到歌单错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500

# 删除歌单中的歌曲接口
@user.route('/playlist/<int:playlist_id>/remove_song/<int:song_id>', methods=['DELETE'])
@login_required
def remove_song_from_playlist(playlist_id, song_id):
    """
    从歌单中删除歌曲
    """
    try:
        user_id = session.get('user_id')
        
        # 验证song_id格式
        if not isinstance(song_id, int):
            return jsonify({'message': '歌曲ID格式错误'}), 400
        
        with Mysql() as mysql:
            # 检查歌单是否存在
            if session.get('is_admin'):
                # 管理员可以修改任意歌单
                playlist = mysql.sql(
                    "SELECT id FROM playlist WHERE id = %s AND deleted=0",
                    [playlist_id]
                )
            else:
                # 普通用户只能修改自己的歌单
                playlist = mysql.sql(
                    "SELECT id FROM playlist WHERE id = %s AND user_id = %s AND deleted=0",
                    [playlist_id, user_id]
                )
            
            if not (isinstance(playlist, list) and playlist):
                return jsonify({'message': '歌单不存在或无权访问'}), 404
            
            # 检查歌曲是否在歌单中
            existing = mysql.sql(
                "SELECT id FROM playlist_song WHERE playlist_id = %s AND song_id = %s",
                [playlist_id, song_id]
            )
            
            if not (isinstance(existing, list) and existing):
                return jsonify({'message': '歌曲不在歌单中'}), 404
            
            # 从歌单中删除歌曲
            result = mysql.sql(
                "DELETE FROM playlist_song WHERE playlist_id = %s AND song_id = %s",
                [playlist_id, song_id]
            )
            
            # 处理返回值：如果是元组（来自update方法），取第一个元素作为受影响的行数
            affected_rows = result[0] if isinstance(result, tuple) else result
            if affected_rows > 0:
                # 更新歌单的更新时间
                mysql.sql(
                    "UPDATE playlist SET update_time = CURRENT_TIMESTAMP WHERE id = %s",
                    [playlist_id]
                )
                
                current_app.logger.info(f"用户 {user_id} 从歌单 {playlist_id} 中删除歌曲 {song_id} 成功")
                return jsonify({'message': '歌曲删除成功'}), 200
            else:
                return jsonify({'message': '歌曲删除失败'}), 500
                
    except Exception as e:
        current_app.logger.error(f"从歌单删除歌曲错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500

# 更新歌单接口
@user.route('/playlist/<int:playlist_id>', methods=['PUT'])
@login_required
def update_playlist(playlist_id):
    """
    修改歌单信息
    PUT参数: name (歌单名称), cover_url (歌单封面URL), description (歌单描述)
    """
    try:
        user_id = session.get('user_id')
        data = request.json or {}
        
        # 获取要更新的字段
        name = data.get('name')
        cover_url = data.get('cover_url')
        description = data.get('description')
        
        # 验证参数 - 至少提供一个字段进行更新
        if name is None and cover_url is None and description is None:
            return jsonify({'message': '请提供要更新的歌单名称、封面或描述'}), 400
        
        # 验证歌单名称
        if name is not None:
            if not isinstance(name, str):
                return jsonify({'message': '歌单名称格式错误'}), 400
            name = name.strip()
            if not name:
                return jsonify({'message': '歌单名称不能为空'}), 400
            if len(name) > 50:
                return jsonify({'message': '歌单名称长度不能超过50个字符'}), 400
        
        # 验证封面URL
        if cover_url is not None:
            if not isinstance(cover_url, str):
                return jsonify({'message': '封面URL格式错误'}), 400
            # 不再限制封面URL长度（数据库已修改为TEXT类型）
        
        # 验证描述
        if description is not None:
            if not isinstance(description, str):
                return jsonify({'message': '描述格式错误'}), 400
            # 描述可以为空字符串（表示清除描述）
        
        with Mysql() as mysql:
            # 首先检查歌单是否存在且属于当前用户，添加逻辑删除条件
            playlist = mysql.sql(
                "SELECT id FROM playlist WHERE id = %s AND user_id = %s AND deleted=0",
                [playlist_id, user_id]
            )
            
            if not (isinstance(playlist, list) and playlist):
                return jsonify({'message': '歌单不存在或无权访问'}), 404
            
            # 构建更新语句
            update_fields = []
            params = []
            
            if name is not None:
                update_fields.append("name = %s")
                params.append(name)
            
            if cover_url is not None:
                update_fields.append("cover_url = %s")
                params.append(cover_url)
            
            if description is not None:
                update_fields.append("description = %s")
                params.append(description)
            
            # 添加更新时间
            update_fields.append("update_time = CURRENT_TIMESTAMP")
            
            # 添加playlist_id到参数列表
            params.append(playlist_id)
            
            # 执行更新
            sql = f"UPDATE playlist SET {', '.join(update_fields)} WHERE id = %s"
            result = mysql.sql(sql, params)
            
            # Mysql.sql方法执行update时返回元组(count, rowid)
            if isinstance(result, tuple) and len(result) > 0 and result[0] is not None and result[0] > 0:
                current_app.logger.info(f"用户 {user_id} 更新歌单 {playlist_id} 信息成功")
                return jsonify({'message': '歌单信息更新成功'}), 200
            else:
                return jsonify({'message': '歌单信息更新失败'}), 500
                
    except Exception as e:
        current_app.logger.error(f"更新歌单信息错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500

# 删除歌单接口
@user.route('/playlist/<int:playlist_id>', methods=['DELETE'])
@login_required
def delete_playlist(playlist_id):
    """
    删除歌单
    级联删除歌单中的所有歌曲记录
    """
    try:
        user_id = session.get('user_id')
        
        with Mysql() as mysql:
            # 权限以数据库为准，避免降权/封禁后旧 session 仍可越权
            current_user = mysql.sql(
                "SELECT is_admin FROM user WHERE id = %s AND deleted = 0 AND status = 0",
                [user_id]
            )
            is_admin = bool(current_user and current_user[0].get('is_admin'))

            # 首先检查歌单是否存在，根据用户权限决定是否检查归属
            if is_admin:
                # 管理员可以删除任意歌单
                playlist = mysql.sql(
                    "SELECT id, name FROM playlist WHERE id = %s AND deleted=0",
                    [playlist_id]
                )
            else:
                # 普通用户只能删除自己的歌单
                playlist = mysql.sql(
                    "SELECT id, name FROM playlist WHERE id = %s AND user_id = %s AND deleted=0",
                    [playlist_id, user_id]
                )
            
            if not (isinstance(playlist, list) and playlist):
                return jsonify({'message': '歌单不存在或无权访问'}), 404
            
            playlist_name = playlist[0].get('name', '')
            
            # 使用逻辑删除代替物理删除
            if is_admin:
                # 管理员可以删除任意歌单
                playlist_delete_result = mysql.sql(
                    "UPDATE playlist SET deleted=1 WHERE id = %s",
                    [playlist_id]
                )
            else:
                # 普通用户只能删除自己的歌单
                playlist_delete_result = mysql.sql(
                    "UPDATE playlist SET deleted=1 WHERE id = %s AND user_id = %s",
                    [playlist_id, user_id]
                )
            
            # 检查删除是否成功
            if isinstance(playlist_delete_result, tuple) and len(playlist_delete_result) > 0 and playlist_delete_result[0] is not None and playlist_delete_result[0] > 0:
                current_app.logger.info(f"用户 {user_id} 删除歌单成功: ID {playlist_id}, 名称 '{playlist_name}'")
                return jsonify({'message': '歌单删除成功'}), 200
            else:
                return jsonify({'message': '歌单删除失败'}), 500
                
    except Exception as e:
        current_app.logger.error(f"删除歌单错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500

# 保存播放历史接口
@user.route('/save_history', methods=['POST'])
@login_required
def save_play_history():
    """
    保存用户播放历史（去重并更新时间）
    """
    try:
        # 获取用户ID
        user_id = session.get('user_id')
        
        # 统一获取歌曲ID，同时支持JSON和表单格式
        if request.is_json:
            data = request.get_json()
            song_id = data.get('song_id')
        else:
            song_id = request.form.get('song_id')
        
        if not song_id:
            return jsonify({'message': '歌曲ID不能为空'}), 400
        
        # 确保song_id是整数
        try:
            song_id = int(song_id)
            # 限制song_id的范围，确保不会超出MySQL BIGINT类型的范围
            if song_id < -9223372036854775808 or song_id > 9223372036854775807:
                return jsonify({'message': '歌曲ID超出有效范围'}), 400
        except ValueError:
            return jsonify({'message': '歌曲ID格式错误'}), 400
        
        # 保存到数据库（利用唯一约束原子地插入或更新，消除查插竞态）
        with Mysql() as mysql:
            mysql.sql(
                "INSERT INTO play_history (user_id, song_id) VALUES (%s, %s) "
                "ON DUPLICATE KEY UPDATE play_time=CURRENT_TIMESTAMP",
                [user_id, song_id]
            )
            # 执行成功即认为保存成功（受影响行数 0 表示同一秒内重复保存，记录已存在）
            current_app.logger.info(f"用户 {user_id} 播放历史保存成功: 歌曲ID {song_id}")
            return jsonify({'message': '播放历史保存成功'}), 200
                
    except Exception as e:
        current_app.logger.error(f"保存播放历史错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500

# 获取播放历史接口
@user.route('/get_history', methods=['GET'])
@login_required
def get_play_history():
    """
    获取用户播放历史
    支持分页参数，默认每页10条记录
    """
    try:
        # 获取用户ID
        user_id = session.get('user_id')
        
        # 获取分页参数（page_size 上限 1000：播放历史按 (user_id, song_id) 去重存储，
        # 单用户记录数 = 听过的不同歌曲数，前端一次性全量加载即可，无需真正分页）
        page = request.args.get('page', 1, type=int)
        page_size = request.args.get('page_size', 10, type=int)
        page = max(1, page)
        page_size = max(1, min(page_size, 1000))
        
        # 计算偏移量
        offset = (page - 1) * page_size
        
        # 从数据库获取播放历史，按播放时间倒序排列
        with Mysql() as mysql:
            # 获取总记录数
            total_count = mysql.sql(
                "SELECT COUNT(*) as count FROM play_history WHERE user_id = %s",
                [user_id]
            )
            total = total_count[0]['count'] if total_count else 0
            
            # 获取分页数据
            history_list = mysql.sql(
                """
                SELECT song_id, play_time 
                FROM play_history 
                WHERE user_id = %s 
                ORDER BY play_time DESC 
                LIMIT %s OFFSET %s
                """,
                [user_id, page_size, offset]
            )
            
            # 去重处理，保留最新的播放记录
            unique_songs = {}
            if history_list is not None:
                for record in history_list:
                    if record['song_id'] not in unique_songs:
                        unique_songs[record['song_id']] = record
            
            # 转换为列表
            unique_history = list(unique_songs.values())
            
            # 批量获取歌曲详情
            song_ids = [record['song_id'] for record in unique_history]
            enriched_history = []
            
            try:
                # 使用缓存 + 批量获取：命中缓存的歌曲不再请求网易云 API，
                # 只对未命中的 ID 发起批量请求，外部接口慢时历史页秒开
                song_details_map = {}
                uncached_ids = []
                now_ts = time.time()
                for sid in song_ids:
                    cached = _song_detail_cache.get(sid)
                    if cached and now_ts - cached[1] < _SONG_DETAIL_CACHE_TTL:
                        song_details_map[sid] = cached[0]
                    else:
                        uncached_ids.append(sid)

                for i in range(0, len(uncached_ids), 50):
                    batch_ids = uncached_ids[i:i+50]

                    # 使用批量获取函数
                    batch_result = get_songs_detail(batch_ids)

                    # 处理批量结果并写入缓存
                    if batch_result and batch_result.get('code') == 200 and 'songs' in batch_result:
                        for song in batch_result['songs']:
                            if song and 'id' in song:
                                song_details_map[song['id']] = song
                                _song_detail_cache[song['id']] = (song, time.time())

                _cleanup_song_detail_cache()
                
                # 构建丰富的历史记录列表
                for record in unique_history:
                    song_id = record['song_id']
                    try:
                        if song_id in song_details_map:
                            song = song_details_map[song_id]
                            # 丰富历史记录数据
                            enriched_record = {
                                'song_id': song_id,
                                'play_time': _format_play_time(record['play_time']),
                                'name': song.get('name', '未知歌曲'),
                                'artist': '/'.join([ar.get('name', '') for ar in song.get('ar', []) if ar.get('name')]),
                                'cover_url': song.get('al', {}).get('picUrl', ''),
                                'album': song.get('al', {}).get('name', '未知专辑'),
                                'duration': song.get('dt', 0)  # 毫秒
                            }
                            enriched_history.append(enriched_record)
                        else:
                            # 获取失败，使用基本信息
                            enriched_history.append({
                                'song_id': song_id,
                                'play_time': _format_play_time(record['play_time']),
                                'name': f'歌曲ID: {song_id}',
                                'artist': '未知歌手',
                                'cover_url': '',
                                'album': '未知专辑',
                                'duration': 0
                            })
                    except Exception as e:
                        current_app.logger.error(f"处理歌曲{song_id}详情失败: {str(e)}")
                        # 失败时仍然添加基本信息
                        enriched_history.append({
                            'song_id': song_id,
                            'play_time': _format_play_time(record['play_time']),
                            'name': f'歌曲ID: {song_id}',
                            'artist': '未知歌手',
                            'cover_url': '',
                            'album': '未知专辑',
                            'duration': 0
                        })
            except Exception as e:
                current_app.logger.error(f"批量获取歌曲详情失败: {str(e)}")
                # 如果批量获取失败，返回原始数据（同样格式化时间）
                enriched_history = [
                    {**record, 'play_time': _format_play_time(record['play_time'])}
                    for record in unique_history
                ]
            
            # 计算总页数
            total_pages = (total + page_size - 1) // page_size
            
            # 构造响应数据
            data = {
                'history': enriched_history,
                'total': total,
                'page': page,
                'page_size': page_size,
                'total_pages': total_pages,
                'has_details': len(enriched_history) > 0 and 'name' in enriched_history[0]
            }
            
            current_app.logger.info(f"用户 {user_id} 获取播放历史成功: 第{page}页，共{total_pages}页")
            return jsonify(data), 200

    except Exception as e:
        current_app.logger.error(f"获取播放历史错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500


# 删除单条播放历史接口
@user.route('/history/<int:song_id>', methods=['DELETE'])
@login_required
def delete_history_item(song_id):
    """
    删除当前用户的一条播放历史
    """
    try:
        user_id = session.get('user_id')

        with Mysql() as mysql:
            affected, _ = mysql.update(
                "DELETE FROM play_history WHERE user_id = %s AND song_id = %s",
                [user_id, song_id]
            )

        if affected > 0:
            current_app.logger.info(f"用户 {user_id} 删除播放历史成功: 歌曲ID {song_id}")
            return jsonify({'message': '删除成功'}), 200
        else:
            return jsonify({'message': '记录不存在'}), 404

    except Exception as e:
        current_app.logger.error(f"删除播放历史错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500


# 清空播放历史接口
@user.route('/history', methods=['DELETE'])
@login_required
def clear_history():
    """
    清空当前用户的全部播放历史
    """
    try:
        user_id = session.get('user_id')

        with Mysql() as mysql:
            affected, _ = mysql.update(
                "DELETE FROM play_history WHERE user_id = %s",
                [user_id]
            )

        current_app.logger.info(f"用户 {user_id} 清空播放历史成功: 共 {affected} 条")
        return jsonify({'message': '播放历史已清空', 'deleted': affected}), 200

    except Exception as e:
        current_app.logger.error(f"清空播放历史错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500


# 修改用户名称接口
@user.route('/update_username', methods=['POST'])
@login_required
def update_username():
    """
    修改用户名称
    POST参数: new_username (新的用户名)
    """
    try:
        user_id = session.get('user_id')
        
        # 获取并验证新用户名
        # 先尝试获取表单数据，如果没有再尝试获取JSON数据
        data = dict(request.form)
        if not data:
            data = request.get_json(silent=True, force=True) or {}
        new_username = data.get('new_username', '').strip()
        
        # 验证新用户名格式
        if not new_username:
            return jsonify({'message': '用户名不能为空'}), 400
            
        # 使用现有的验证函数检查用户名格式
        # 这里只验证用户名，所以密码参数传入None
        error = validate_user_input(new_username, None)
        if error:
            return jsonify({'message': error}), 400
        
        with Mysql() as mysql:
            # 检查新用户名是否已被其他用户使用
            existing_user = mysql.sql(
                "SELECT id FROM user WHERE username=%s AND deleted=0 AND status=0 AND id!=%s",
                [new_username, user_id]
            )
            
            if isinstance(existing_user, list) and len(existing_user) > 0:
                return jsonify({'message': '用户名已存在'}), 400
            
            # 更新用户名称
            result = mysql.sql(
                "UPDATE user SET username=%s, update_time=CURRENT_TIMESTAMP WHERE id=%s",
                [new_username, user_id]
            )
            
            if isinstance(result, tuple) and len(result) > 0 and result[0] is not None and result[0] > 0:
                # 更新会话中的用户名
                session['username'] = new_username
                current_app.logger.info(f"用户 {user_id} 修改用户名成功: {new_username}")
                return jsonify({'message': '用户名修改成功'}), 200
            else:
                return jsonify({'message': '用户名修改失败'}), 500
                
    except Exception as e:
        current_app.logger.error(f"修改用户名错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500


# 修改用户密码接口
@user.route('/update_password', methods=['POST'])
@login_required
def update_password():
    """
    修改用户密码
    POST参数: old_password (原密码), new_password (新密码), confirm_password (确认新密码)
    """
    try:
        user_id = session.get('user_id')
        
        # 获取并验证密码信息
        # 先尝试获取表单数据，如果没有再尝试获取JSON数据
        data = dict(request.form)
        if not data:
            data = request.get_json(silent=True, force=True) or {}
        old_password = data.get('old_password', data.get('current_password', '')).strip()
        new_password = data.get('new_password', '').strip()
        confirm_password = data.get('confirm_password', '').strip()
        
        # 验证密码格式
        error = validate_user_input('', new_password, confirm_password)
        if error:
            return jsonify({'message': error}), 400
        
        # 检查原密码是否正确
        with Mysql() as mysql:
            # 验证原密码
            user = mysql.sql(
                "SELECT id, password FROM user WHERE id=%s AND deleted=0 AND status=0",
                [user_id]
            )
            
            if not (isinstance(user, list) and len(user) > 0):
                return jsonify({'message': '原密码错误'}), 400
            
            ok, _ = verify_password(user[0].get('password'), old_password)
            if not ok:
                return jsonify({'message': '原密码错误'}), 400
            
            # 更新密码
            hashed_new_password = hash_password(new_password)
            result = mysql.sql(
                "UPDATE user SET password=%s, update_time=CURRENT_TIMESTAMP WHERE id=%s",
                [hashed_new_password, user_id]
            )
            
            if isinstance(result, tuple) and len(result) > 0 and result[0] is not None and result[0] > 0:
                current_app.logger.info(f"用户 {user_id} 修改密码成功")
                # 使旧会话立即失效，避免密码泄露后攻击者继续持有登录态
                session.clear()
                return jsonify({'message': '密码修改成功'}), 200
            else:
                return jsonify({'message': '密码修改失败'}), 500
    except Exception as e:
        current_app.logger.error(f"修改密码错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500


# 同时修改用户名和密码接口
@user.route('/update_account_info', methods=['POST'])
@login_required
def update_account_info():
    """
    同时修改用户名和密码
    POST参数: new_username (新用户名), current_password (当前密码), new_password (新密码)
    """
    try:
        user_id = session.get('user_id')
        
        # 获取并验证所有信息
        # 先尝试获取表单数据，如果没有再尝试获取JSON数据
        data = dict(request.form)
        if not data:
            data = request.get_json(silent=True, force=True) or {}
        new_username = data.get('new_username', '').strip()
        current_password = data.get('current_password', '').strip()
        new_password = data.get('new_password', '').strip()
        
        # 验证所有字段
        if not new_username:
            return jsonify({'message': '用户名不能为空'}), 400
        
        if not current_password:
            return jsonify({'message': '当前密码不能为空'}), 400
        
        if not new_password:
            return jsonify({'message': '新密码不能为空'}), 400
        
        # 验证用户名和密码格式
        error = validate_user_input(new_username, new_password)
        if error:
            return jsonify({'message': error}), 400
        
        with Mysql() as mysql:
            # 检查当前密码是否正确
            user = mysql.sql(
                "SELECT id, password FROM user WHERE id=%s AND deleted=0 AND status=0",
                [user_id]
            )
            
            if not (isinstance(user, list) and len(user) > 0):
                return jsonify({'message': '当前密码错误'}), 400
            
            ok, _ = verify_password(user[0].get('password'), current_password)
            if not ok:
                return jsonify({'message': '当前密码错误'}), 400
            
            # 检查新用户名是否已被其他用户使用
            existing_user = mysql.sql(
                "SELECT id FROM user WHERE username=%s AND deleted=0 AND status=0 AND id!=%s",
                [new_username, user_id]
            )
            
            if isinstance(existing_user, list) and len(existing_user) > 0:
                return jsonify({'message': '用户名已存在'}), 400
            
            # 同时更新用户名和密码
            hashed_new_password = hash_password(new_password)
            result = mysql.sql(
                "UPDATE user SET username=%s, password=%s, update_time=CURRENT_TIMESTAMP WHERE id=%s",
                [new_username, hashed_new_password, user_id]
            )
            
            if isinstance(result, tuple) and len(result) > 0 and result[0] is not None and result[0] > 0:
                # 更新会话中的用户名
                session['username'] = new_username
                current_app.logger.info(f"用户 {user_id} 同时修改用户名和密码成功: {new_username}")
                return jsonify({'message': '账户信息修改成功'}), 200
            else:
                return jsonify({'message': '账户信息修改失败'}), 500
    except Exception as e:
        current_app.logger.error(f"修改账户信息错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500


# 修改网易云用户ID接口
@user.route('/update_netease_user_id', methods=['POST'])
@login_required
def update_netease_user_id():
    """
    修改网易云用户ID
    POST参数: new_netease_user_id (新的网易云用户ID)
    """
    try:
        user_id = session.get('user_id')
        
        # 获取并验证新的网易云用户ID
        # 先尝试获取表单数据，如果没有再尝试获取JSON数据
        data = dict(request.form)
        if not data:
            data = request.get_json(silent=True, force=True) or {}
        new_netease_user_id = data.get('new_netease_user_id', '')
        
        # 验证参数
        if new_netease_user_id is None or new_netease_user_id == '':
            # 允许设置为空值
            netease_user_id_value = None
        else:
            try:
                # 尝试将参数转换为整数
                netease_user_id_value = int(new_netease_user_id)
                # 验证是否在BIGINT范围内
                if netease_user_id_value < -9223372036854775808 or netease_user_id_value > 9223372036854775807:
                    return jsonify({'message': '网易云用户ID超出有效范围'}), 400
            except ValueError:
                return jsonify({'message': '网易云用户ID格式错误，必须是整数'}), 400
        
        with Mysql() as mysql:
            # 更新网易云用户ID
            result = mysql.sql(
                "UPDATE user SET netease_user_id=%s, update_time=CURRENT_TIMESTAMP WHERE id=%s",
                [netease_user_id_value, user_id]
            )
            
            # 检查更新是否成功，Mysql.update返回 (count, rowid)
            if isinstance(result, tuple) and len(result) > 0 and result[0] is not None and result[0] > 0:
                # 同步更新session中的netease_user_id
                session['netease_user_id'] = netease_user_id_value
                current_app.logger.info(f"用户 {user_id} 修改网易云用户ID成功: {netease_user_id_value}")
                return jsonify({'message': '网易云用户ID修改成功'}), 200
            else:
                return jsonify({'message': '网易云用户ID修改失败'}), 500
                
    except Exception as e:
        current_app.logger.error(f"修改网易云用户ID错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500


# 获取用户信息接口
@user.route('/get_user_info', methods=['GET'])
@login_required
def get_user_info():
    """
    获取用户信息
    """
    try:
        user_id = session.get('user_id')
        
        with Mysql() as mysql:
            # 获取用户信息
            select_sql = "SELECT id, username, netease_user_id, status, is_admin FROM user WHERE id = %s AND deleted = 0"
            user_list = mysql.sql(select_sql, [user_id])
            if not user_list:
                return jsonify({'message': '用户不存在'}), 404

            return jsonify({
                'message': '获取用户信息成功',
                'data': {
                    'id': user_list[0]['id'],
                    'username': user_list[0]['username'],
                    'netease_user_id': user_list[0]['netease_user_id'],
                    'status': user_list[0]['status'],
                    'is_admin': user_list[0]['is_admin']
                }
            }), 200
                
    except Exception as e:
        current_app.logger.error(f"获取用户信息错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500

