from flask import Blueprint, request, jsonify, current_app, session, render_template
from functools import wraps
from apps.tool.Mysql import Mysql
from apps.tool.security import (
    hash_password, verify_password,
    is_login_locked, record_login_failure, clear_login_failures,
)
from apps.tool.auth_decorators import admin_required
from apps.tool.captcha import issue_captcha, check_captcha

# 创建admin蓝图
admin_bp = Blueprint('admin', __name__, url_prefix='/admin')

# 管理页面路由
@admin_bp.route('/')
def admin_index():
    """渲染管理页外壳；未登录时前端显示登录框，所有数据接口由 admin_required 鉴权。"""
    return render_template('admin/index.html', admin_base=current_app.config.get('ADMIN_PATH', '/admin'))


# 后台登录验证码图片（SVG）
@admin_bp.route('/captcha')
def admin_captcha():
    """返回自绘验证码；答案存在 session 里，一次性使用。"""
    svg = issue_captcha()
    from flask import Response
    resp = Response(svg, mimetype='image/svg+xml')
    resp.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    return resp


def _admin_captcha_from_request():
    if request.is_json:
        data = request.get_json(silent=True) or {}
        return str(data.get('captcha', '') or '').strip()
    return request.form.get('captcha', '').strip()


# 管理员登录接口
@admin_bp.route('/login', methods=['POST'])
def admin_login():
    """
    管理员登录接口
    """
    try:
        # 获取登录参数
        if request.is_json:
            data = request.get_json()
            username = data.get('username')
            password = data.get('password')
        else:
            username = request.form.get('username')
            password = request.form.get('password')
        
        # 参数验证
        if not username or not password:
            return jsonify({'code': 400, 'msg': '请提供用户名和密码', 'data': None}), 400

        # 验证码校验（一次性、带时效）
        if not check_captcha(_admin_captcha_from_request()):
            return jsonify({'code': 400, 'msg': '验证码错误或已过期，请刷新后重试', 'data': None}), 400

        # 与用户登录共用账号维度失败锁定，抵御分布式爆破
        locked = is_login_locked(username)
        if locked > 0:
            return jsonify({'code': 429, 'msg': '失败次数过多，请稍后再试', 'data': None}), 429

        # 查询用户信息
        with Mysql() as mysql:
            user = mysql.sql("SELECT id, username, password, status, is_admin FROM user WHERE username=%s AND deleted = 0", [username])

            # 用户不存在或密码错误：统一响应，避免枚举账号状态
            if not user:
                record_login_failure(username)
                return jsonify({'code': 401, 'msg': '用户名或密码错误', 'data': None}), 401

            user = user[0]

            # 验证密码（兼容存量 SHA-256，命中后自动升级为 scrypt）
            ok, upgraded_hash = verify_password(user['password'], password)
            if not ok:
                record_login_failure(username)
                return jsonify({'code': 401, 'msg': '用户名或密码错误', 'data': None}), 401

            if user['status'] != 0 or not user['is_admin']:
                return jsonify({'code': 401, 'msg': '用户名或密码错误', 'data': None}), 401

            clear_login_failures(username)

            if upgraded_hash:
                mysql.sql("UPDATE user SET password=%s WHERE id=%s", [upgraded_hash, user['id']])
                
            # 设置session
            session['user_id'] = user['id']
            session['username'] = user['username']
            session['is_admin'] = True
            
            # 记录日志
            current_app.logger.info(f"管理员登录成功: {username}")
            
            return jsonify({
                'code': 200,
                'msg': '登录成功',
                'data': {
                    'user_id': user['id'],
                    'username': user['username'],
                    'is_admin': user['is_admin']
                }
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"管理员登录错误: {str(e)}")
        return jsonify({
            'code': 500,
            'msg': '系统错误，请稍后重试',
            'data': None
        }), 500


# 管理员接口：退出登录
@admin_bp.route('/logout', methods=['POST'])
def admin_logout():
    """
    管理员退出登录接口
    """
    try:
        # 记录退出登录的管理员信息
        if 'username' in session:
            username = session['username']
            current_app.logger.info(f"管理员退出登录: {username}")
        
        # 清除session中的所有信息
        session.clear()
        
        return jsonify({
            'code': 200,
            'msg': '退出登录成功',
            'data': None
        }), 200
        
    except Exception as e:
        current_app.logger.error(f"管理员退出登录错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500




# 管理员接口：获取当前登录管理员信息
@admin_bp.route('/me', methods=['GET'])
@admin_required
def get_current_admin_info():
    """
    获取当前登录管理员信息接口
    """
    try:
        # 从session获取当前用户ID
        user_id = session.get('user_id')
        
        with Mysql() as mysql:
            # 查询管理员详细信息
            user = mysql.sql(
                "SELECT id, username, netease_user_id, status, is_admin, create_time, update_time "
                "FROM user WHERE id = %s AND deleted = 0",
                [user_id]
            )
            
            if not user:
                return jsonify({
                    'code': 404,
                    'msg': '管理员不存在',
                    'data': None
                }), 404
            
            current_app.logger.info(f"获取当前管理员信息成功: 用户ID {user_id}")
            
            return jsonify({
                'code': 200,
                'msg': '获取管理员信息成功',
                'data': user[0]
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"获取管理员信息错误: {str(e)}")
        return jsonify({
            'code': 500,
            'msg': '系统错误，请稍后重试',
            'data': None
        }), 500


# 管理员接口：修改当前登录管理员的名称和密码
@admin_bp.route('/profile', methods=['PUT'])
@admin_required
def update_admin_profile():
    """
    修改当前登录管理员的名称和密码接口
    """
    try:
        # 从session获取当前管理员ID
        user_id = session.get('user_id')
        
        # 获取请求数据
        data = request.get_json() or {}
        username = data.get('username')
        password = data.get('password')
        
        # 检查至少提供了一个需要修改的字段
        if not any([username, password]):
            return jsonify({
                'code': 400,
                'msg': '请至少提供一个需要修改的字段（用户名或密码）',
                'data': None
            }), 400
        
        with Mysql() as mysql:
            # 检查管理员是否存在
            admin = mysql.sql("SELECT id, username FROM user WHERE id = %s AND deleted = 0", [user_id])
            if not admin:
                return jsonify({
                    'code': 404,
                    'msg': '管理员不存在',
                    'data': None
                }), 404
            
            # 构建更新语句
            update_fields = []
            update_values = []
            
            if username:
                username = username.strip()
                if not username:
                    return jsonify({
                        'code': 400,
                        'msg': '用户名不能为空',
                        'data': None
                    }), 400
                    
                # 检查用户名是否已存在
                existing_admin = mysql.sql(
                    "SELECT id FROM user WHERE username=%s AND deleted=0 AND id!=%s",
                    [username, user_id]
                )
                if existing_admin:
                    return jsonify({
                        'code': 400,
                        'msg': '用户名已存在',
                        'data': None
                    }), 400
                    
                update_fields.append("username = %s")
                update_values.append(username)
                
                # 更新session中的用户名
                session['username'] = username
            
            if password:
                password = password.strip()
                if not password:
                    return jsonify({
                        'code': 400,
                        'msg': '密码不能为空',
                        'data': None
                    }), 400
                    
                # 对密码进行哈希处理
                hashed_password = hash_password(password)
                update_fields.append("password = %s")
                update_values.append(hashed_password)

            if update_fields:
                # 添加更新时间
                update_fields.append("update_time = CURRENT_TIMESTAMP")
                
                # 构建完整的更新SQL
                update_sql = "UPDATE user SET " + ", ".join(update_fields) + " WHERE id = %s"
                update_values.append(user_id)
                
                # 执行更新
                mysql.sql(update_sql, update_values)
                
                current_app.logger.info(f"管理员修改自己的信息成功: 用户ID {user_id}")
                return jsonify({
                    'code': 200,
                    'msg': '修改管理员信息成功',
                    'data': None
                }), 200
            else:
                return jsonify({
                    'code': 400,
                    'msg': '没有可更新的字段',
                    'data': None
                }), 400
                
    except Exception as e:
        current_app.logger.error(f"管理员修改自己信息错误: {str(e)}")
        return jsonify({
            'code': 500,
            'msg': '系统错误，请稍后重试',
            'data': None
        }), 500


# 管理员接口：获取系统设置
@admin_bp.route('/settings', methods=['GET'])
@admin_required
def get_system_settings():
    """获取后台可配置项及当前生效值"""
    try:
        from apps.tool import system_config as sc
        current_values = sc.get_current_values()
        items = []
        for item in sc.CONFIG_ITEMS:
            row = dict(item)
            row['value'] = current_values.get(item['key'], '')
            row.pop('target', None)
            items.append(row)
        return jsonify({'code': 200, 'msg': '获取系统设置成功', 'data': {'items': items}}), 200
    except Exception as e:
        current_app.logger.error(f"获取系统设置错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500


# 管理员接口：保存系统设置
@admin_bp.route('/settings', methods=['PUT'])
@admin_required
def update_system_settings():
    """保存系统设置（持久化到数据库 + 立即生效）"""
    try:
        from apps.tool import system_config as sc
        data = request.get_json(silent=True) or {}
        if not data:
            return jsonify({'code': 400, 'msg': '没有可更新的配置项', 'data': None}), 400

        # 先全部校验，避免部分写入
        normalized = {}
        for key, value in data.items():
            # 掩码表示“不修改”，避免保存时把 ******** 写成真实 Cookie
            if key == 'NETEASE_MUSIC_COOKIE' and value == sc.MASKED_VALUE:
                continue
            try:
                normalized[key] = sc.normalize(key, value)
            except ValueError as e:
                return jsonify({'code': 400, 'msg': str(e), 'data': None}), 400

        from flask import current_app as _app
        for key, value in normalized.items():
            sc.save_config(key, value)
            sc.apply_config(key, value, _app)

        current_app.logger.info(f"管理员更新系统设置成功: {', '.join(normalized.keys())}")
        return jsonify({'code': 200, 'msg': '系统设置已保存并生效', 'data': None}), 200
    except Exception as e:
        current_app.logger.error(f"保存系统设置错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500


# 管理员接口：首页轮播图 CRUD
@admin_bp.route('/home_banners', methods=['GET'])
@admin_required
def admin_home_banners():
    try:
        with Mysql() as mysql:
            rows = mysql.sql(
                '''SELECT id, title, description, image_url, link_url, sort_order, status, create_time
                   FROM home_banner ORDER BY sort_order ASC, id DESC'''
            )
        return jsonify({'code': 200, 'msg': '获取轮播图成功', 'data': {'items': rows or []}}), 200
    except Exception as e:
        current_app.logger.error(f"管理员获取轮播图失败: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误', 'data': None}), 500


@admin_bp.route('/home_banners', methods=['POST'])
@admin_required
def admin_add_home_banner():
    try:
        data = request.get_json(silent=True) or {}
        title = (data.get('title') or '').strip()
        image_url = (data.get('image_url') or '').strip()
        if not title or not image_url:
            return jsonify({'code': 400, 'msg': '标题和图片地址不能为空', 'data': None}), 400
        try:
            sort_order = int(data.get('sort_order', 0))
        except (ValueError, TypeError):
            return jsonify({'code': 400, 'msg': '排序值必须是整数', 'data': None}), 400
        with Mysql() as mysql:
            mysql.sql(
                '''INSERT INTO home_banner (title, description, image_url, link_url, sort_order, status)
                   VALUES (%s, %s, %s, %s, %s, %s)''',
                [title, (data.get('description') or '').strip(), image_url,
                 (data.get('link_url') or '').strip(), sort_order, 1 if data.get('status', True) else 0]
            )
        current_app.logger.info(f"管理员新增首页轮播: {title}")
        return jsonify({'code': 200, 'msg': '添加成功', 'data': None}), 200
    except Exception as e:
        current_app.logger.error(f"管理员新增轮播图失败: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误', 'data': None}), 500


@admin_bp.route('/home_banners/<int:item_id>', methods=['PUT', 'DELETE'])
@admin_required
def admin_edit_home_banner(item_id):
    try:
        with Mysql() as mysql:
            existing = mysql.sql('SELECT id FROM home_banner WHERE id = %s', [item_id])
            if not existing:
                return jsonify({'code': 404, 'msg': '轮播图不存在', 'data': None}), 404
            if request.method == 'DELETE':
                mysql.sql('DELETE FROM home_banner WHERE id = %s', [item_id])
                current_app.logger.info(f"管理员删除首页轮播 {item_id}")
                return jsonify({'code': 200, 'msg': '删除成功', 'data': None}), 200

            data = request.get_json(silent=True) or {}
            title = (data.get('title') or '').strip()
            image_url = (data.get('image_url') or '').strip()
            if not title or not image_url:
                return jsonify({'code': 400, 'msg': '标题和图片地址不能为空', 'data': None}), 400
            try:
                sort_order = int(data.get('sort_order', 0))
            except (ValueError, TypeError):
                return jsonify({'code': 400, 'msg': '排序值必须是整数', 'data': None}), 400
            mysql.sql(
                '''UPDATE home_banner SET title=%s, description=%s, image_url=%s,
                   link_url=%s, sort_order=%s, status=%s WHERE id=%s''',
                [title, (data.get('description') or '').strip(), image_url,
                 (data.get('link_url') or '').strip(), sort_order,
                 1 if data.get('status', True) else 0, item_id]
            )
        current_app.logger.info(f"管理员修改首页轮播 {item_id}")
        return jsonify({'code': 200, 'msg': '保存成功', 'data': None}), 200
    except Exception as e:
        current_app.logger.error(f"管理员操作轮播图失败: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误', 'data': None}), 500


# 管理员接口：首页推荐歌单列表
@admin_bp.route('/home_playlists', methods=['GET'])
@admin_required
def admin_home_playlists():
    try:
        with Mysql() as mysql:
            rows = mysql.sql(
                '''SELECT id, name, cover_url, description, netease_id, sort_order, status, create_time
                   FROM home_playlist ORDER BY sort_order ASC, id DESC'''
            )
        return jsonify({'code': 200, 'msg': '获取首页歌单成功', 'data': {'items': rows or []}}), 200
    except Exception as e:
        current_app.logger.error(f"管理员获取首页歌单失败: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误', 'data': None}), 500


# 管理员接口：新增首页推荐歌单
@admin_bp.route('/home_playlists', methods=['POST'])
@admin_required
def admin_add_home_playlist():
    try:
        data = request.get_json(silent=True) or {}
        name = (data.get('name') or '').strip()
        netease_id = str(data.get('netease_id') or '').strip()
        if not name or not netease_id:
            return jsonify({'code': 400, 'msg': '歌单名称和网易云歌单ID不能为空', 'data': None}), 400
        try:
            sort_order = int(data.get('sort_order', 0))
        except (ValueError, TypeError):
            return jsonify({'code': 400, 'msg': '排序值必须是整数', 'data': None}), 400

        with Mysql() as mysql:
            mysql.sql(
                '''INSERT INTO home_playlist (name, cover_url, description, netease_id, sort_order, status)
                   VALUES (%s, %s, %s, %s, %s, %s)''',
                [name, (data.get('cover_url') or '').strip(), (data.get('description') or '').strip(),
                 netease_id, sort_order, 1 if data.get('status', True) else 0]
            )
        current_app.logger.info(f"管理员新增首页歌单: {name}")
        return jsonify({'code': 200, 'msg': '添加成功', 'data': None}), 200
    except Exception as e:
        current_app.logger.error(f"管理员新增首页歌单失败: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误', 'data': None}), 500


# 管理员接口：修改/删除首页推荐歌单
@admin_bp.route('/home_playlists/<int:item_id>', methods=['PUT', 'DELETE'])
@admin_required
def admin_edit_home_playlist(item_id):
    try:
        with Mysql() as mysql:
            existing = mysql.sql('SELECT id FROM home_playlist WHERE id = %s', [item_id])
            if not existing:
                return jsonify({'code': 404, 'msg': '歌单不存在', 'data': None}), 404

            if request.method == 'DELETE':
                mysql.sql('DELETE FROM home_playlist WHERE id = %s', [item_id])
                current_app.logger.info(f"管理员删除首页歌单 {item_id}")
                return jsonify({'code': 200, 'msg': '删除成功', 'data': None}), 200

            data = request.get_json(silent=True) or {}
            name = (data.get('name') or '').strip()
            netease_id = str(data.get('netease_id') or '').strip()
            if not name or not netease_id:
                return jsonify({'code': 400, 'msg': '歌单名称和网易云歌单ID不能为空', 'data': None}), 400
            try:
                sort_order = int(data.get('sort_order', 0))
            except (ValueError, TypeError):
                return jsonify({'code': 400, 'msg': '排序值必须是整数', 'data': None}), 400

            mysql.sql(
                '''UPDATE home_playlist SET name=%s, cover_url=%s, description=%s,
                   netease_id=%s, sort_order=%s, status=%s WHERE id=%s''',
                [name, (data.get('cover_url') or '').strip(), (data.get('description') or '').strip(),
                 netease_id, sort_order, 1 if data.get('status', True) else 0, item_id]
            )
        current_app.logger.info(f"管理员修改首页歌单 {item_id}")
        return jsonify({'code': 200, 'msg': '保存成功', 'data': None}), 200
    except Exception as e:
        current_app.logger.error(f"管理员操作首页歌单失败: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误', 'data': None}), 500


# ==================== 热门歌单（本地配置） ====================

_hot_playlist_table_ready = False


def _ensure_hot_playlist_table():
    """热门歌单表按需创建，避免老库漏执行迁移。"""
    global _hot_playlist_table_ready
    if _hot_playlist_table_ready:
        return
    with Mysql() as mysql:
        mysql.sql(
            '''CREATE TABLE IF NOT EXISTS hot_playlist (
                id          INT AUTO_INCREMENT PRIMARY KEY,
                netease_id  VARCHAR(64)  NOT NULL COMMENT '网易云歌单ID',
                name        VARCHAR(100) NOT NULL,
                cover_url   TEXT,
                tags        VARCHAR(200) COMMENT '逗号分隔，首个作为分类',
                creator     VARCHAR(100),
                play_count  BIGINT DEFAULT 0,
                track_count INT DEFAULT 0,
                sort_order  INT DEFAULT 0,
                status      TINYINT(1) DEFAULT 1,
                create_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uniq_hot_netease_id (netease_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'''
        )
    _hot_playlist_table_ready = True


def _normalize_hot_playlist(data):
    """校验并提取热门歌单字段。"""
    name = (data.get('name') or '').strip()
    netease_id = str(data.get('netease_id') or '').strip()
    if not name or not netease_id:
        raise ValueError('歌单名称和网易云歌单ID不能为空')
    try:
        sort_order = int(data.get('sort_order', 0))
    except (ValueError, TypeError):
        raise ValueError('排序值必须是整数')
    try:
        play_count = int(data.get('play_count', 0) or 0)
    except (ValueError, TypeError):
        raise ValueError('播放量必须是整数')
    try:
        track_count = int(data.get('track_count', 0) or 0)
    except (ValueError, TypeError):
        raise ValueError('歌曲数必须是整数')
    tags_raw = str(data.get('tags') or '').strip()
    tags = ','.join([t.strip() for t in tags_raw.split(',') if t.strip()])
    return {
        'name': name,
        'netease_id': netease_id,
        'cover_url': (data.get('cover_url') or '').strip(),
        'tags': tags,
        'creator': (data.get('creator') or '').strip(),
        'play_count': play_count,
        'track_count': track_count,
        'sort_order': sort_order,
        'status': 1 if data.get('status', True) else 0,
    }


# 管理员接口：热门歌单列表
@admin_bp.route('/hot_playlists', methods=['GET'])
@admin_required
def admin_hot_playlists():
    try:
        _ensure_hot_playlist_table()
        with Mysql() as mysql:
            rows = mysql.sql(
                '''SELECT id, netease_id, name, cover_url, tags, creator,
                          play_count, track_count, sort_order, status, create_time
                   FROM hot_playlist ORDER BY sort_order ASC, id DESC'''
            )
        return jsonify({'code': 200, 'msg': '获取热门歌单成功', 'data': {'items': rows or []}}), 200
    except Exception as e:
        current_app.logger.error(f"管理员获取热门歌单失败: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误', 'data': None}), 500


# 管理员接口：新增热门歌单
@admin_bp.route('/hot_playlists', methods=['POST'])
@admin_required
def admin_add_hot_playlist():
    try:
        _ensure_hot_playlist_table()
        data = request.get_json(silent=True) or {}
        item = _normalize_hot_playlist(data)
        with Mysql() as mysql:
            dup = mysql.sql('SELECT id FROM hot_playlist WHERE netease_id=%s', [item['netease_id']])
            if dup:
                return jsonify({'code': 400, 'msg': '该网易云歌单ID已存在', 'data': None}), 400
            mysql.sql(
                '''INSERT INTO hot_playlist (netease_id, name, cover_url, tags, creator, play_count, track_count, sort_order, status)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)''',
                [item['netease_id'], item['name'], item['cover_url'], item['tags'], item['creator'],
                 item['play_count'], item['track_count'], item['sort_order'], item['status']]
            )
        current_app.logger.info(f"管理员新增热门歌单: {item['name']}")
        return jsonify({'code': 200, 'msg': '添加成功', 'data': None}), 200
    except ValueError as ve:
        return jsonify({'code': 400, 'msg': str(ve), 'data': None}), 400
    except Exception as e:
        current_app.logger.error(f"管理员新增热门歌单失败: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误', 'data': None}), 500


# 管理员接口：修改/删除热门歌单
@admin_bp.route('/hot_playlists/<int:item_id>', methods=['PUT', 'DELETE'])
@admin_required
def admin_edit_hot_playlist(item_id):
    try:
        _ensure_hot_playlist_table()
        with Mysql() as mysql:
            existing = mysql.sql('SELECT id FROM hot_playlist WHERE id=%s', [item_id])
            if not existing:
                return jsonify({'code': 404, 'msg': '热门歌单不存在', 'data': None}), 404
            if request.method == 'DELETE':
                mysql.sql('DELETE FROM hot_playlist WHERE id=%s', [item_id])
                current_app.logger.info(f"管理员删除热门歌单 {item_id}")
                return jsonify({'code': 200, 'msg': '删除成功', 'data': None}), 200

            data = request.get_json(silent=True) or {}
            item = _normalize_hot_playlist(data)
            dup = mysql.sql('SELECT id FROM hot_playlist WHERE netease_id=%s AND id<>%s',
                            [item['netease_id'], item_id])
            if dup:
                return jsonify({'code': 400, 'msg': '该网易云歌单ID已存在', 'data': None}), 400
            mysql.sql(
                '''UPDATE hot_playlist SET netease_id=%s, name=%s, cover_url=%s, tags=%s, creator=%s,
                   play_count=%s, track_count=%s, sort_order=%s, status=%s WHERE id=%s''',
                [item['netease_id'], item['name'], item['cover_url'], item['tags'], item['creator'],
                 item['play_count'], item['track_count'], item['sort_order'], item['status'], item_id]
            )
        current_app.logger.info(f"管理员修改热门歌单 {item_id}")
        return jsonify({'code': 200, 'msg': '保存成功', 'data': None}), 200
    except ValueError as ve:
        return jsonify({'code': 400, 'msg': str(ve), 'data': None}), 400
    except Exception as e:
        current_app.logger.error(f"管理员操作热门歌单失败: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误', 'data': None}), 500


# 管理员接口：一键同步上游热门歌单到本地配置
@admin_bp.route('/hot_playlists/sync', methods=['POST'])
@admin_required
def admin_sync_hot_playlists():
    try:
        from apps.music import fetch_upstream_hot_playlists
        playlists = fetch_upstream_hot_playlists()
        if not playlists:
            return jsonify({'code': 502, 'msg': '上游没有返回歌单数据', 'data': None}), 502

        _ensure_hot_playlist_table()
        inserted, skipped = 0, 0
        with Mysql() as mysql:
            for p in playlists:
                netease_id = str(p.get('id') or '').strip()
                name = (p.get('name') or '').strip()
                if not netease_id or not name:
                    skipped += 1
                    continue
                dup = mysql.sql('SELECT id FROM hot_playlist WHERE netease_id=%s', [netease_id])
                if dup:
                    skipped += 1
                    continue
                mysql.sql(
                    '''INSERT INTO hot_playlist (netease_id, name, cover_url, tags, creator, play_count, track_count)
                       VALUES (%s, %s, %s, %s, %s, %s, %s)''',
                    [netease_id, name,
                     p.get('coverImgUrl') or '',
                     ','.join(p.get('tags') or []),
                     (p.get('creator') or {}).get('nickname') or '',
                     p.get('playCount') or 0,
                     p.get('trackCount') or 0]
                )
                inserted += 1
        current_app.logger.info(f"管理员同步热门歌单成功: 新增 {inserted}，跳过 {skipped}")
        return jsonify({'code': 200, 'msg': f'同步完成：新增 {inserted}，跳过 {skipped}', 'data': None}), 200
    except Exception as e:
        current_app.logger.error(f"管理员同步热门歌单失败: {str(e)}")
        return jsonify({'code': 500, 'msg': f'同步失败: {str(e)}', 'data': None}), 500


# 管理员接口：获取所有用户列表
@admin_bp.route('/users', methods=['GET'])
@admin_required
def get_all_users():
    """
    管理员获取所有用户列表（分页查询，支持多条件筛选）
    """
    try:
        # 获取分页参数
        current = request.args.get('current', 1, type=int)
        size = request.args.get('size', 10, type=int)
        
        # 获取查询条件
        username = request.args.get('username', '', type=str).strip()
        netease_user_id = request.args.get('netease_user_id', '', type=str).strip()
        status = request.args.get('status', None, type=int)
        is_admin = request.args.get('is_admin', None, type=int)
        
        # 计算偏移量
        offset = (current - 1) * size
        
        with Mysql() as mysql:
            # 构建查询条件
            conditions = []
            params = []
            
            if username:
                conditions.append("username LIKE %s")
                params.append(f"%{username}%")
            
            if netease_user_id:
                conditions.append("netease_user_id = %s")
                params.append(netease_user_id)
            
            if status is not None:
                conditions.append("status = %s")
                params.append(status)
            
            if is_admin is not None:
                conditions.append("is_admin = %s")
                params.append(is_admin)
            
            # 构建SQL查询
            where_clause = " AND ".join(conditions)
            where_clause = f" AND {where_clause}" if where_clause else ""
            
            # 查询当前页数据
            select_sql = f"SELECT id, username, netease_user_id, status, is_admin, create_time FROM user WHERE deleted = 0{where_clause} LIMIT %s OFFSET %s"
            users = mysql.sql(select_sql, params + [size, offset])
            
            # 查询总记录数
            count_sql = f"SELECT COUNT(*) as total FROM user WHERE deleted = 0{where_clause}"
            total_count = mysql.sql(count_sql, params)[0]['total']
            
            # 计算总页数
            total_pages = (total_count + size - 1) // size
            
            return jsonify({
                'code': 200,
                'msg': '获取用户列表成功',
                'data': {
                    'records': users,
                    'current': current,
                    'size': size,
                    'total': total_count,
                    'pages': total_pages
                }
            }), 200
    except Exception as e:
        current_app.logger.error(f"获取用户列表错误: {str(e)}")
        return jsonify({'message': '系统错误，请稍后重试'}), 500


# 管理员接口：根据多条件搜索用户
@admin_bp.route('/users/search', methods=['GET'])
@admin_required
def search_users_by_username():
    """
    管理员根据多条件搜索用户（分页查询）
    """
    try:
        # 获取搜索参数
        username = request.args.get('username', '', type=str).strip()
        netease_user_id = request.args.get('netease_user_id', '', type=str).strip()
        status = request.args.get('status', None, type=int)
        is_admin = request.args.get('is_admin', None, type=int)
        
        # 获取分页参数
        current = request.args.get('current', 1, type=int)
        size = request.args.get('size', 10, type=int)
        
        # 计算偏移量
        offset = (current - 1) * size
        
        # 构建查询条件
        conditions = []
        params = []
        
        if username:
            conditions.append("username LIKE %s")
            params.append(f"%{username}%")
        
        if netease_user_id:
            conditions.append("netease_user_id = %s")
            params.append(netease_user_id)
        
        if status is not None:
            conditions.append("status = %s")
            params.append(status)
        
        if is_admin is not None:
            conditions.append("is_admin = %s")
            params.append(is_admin)
        
        # 构建SQL查询
        where_clause = " AND ".join(conditions)
        where_clause = f" AND {where_clause}" if where_clause else ""
        
        with Mysql() as mysql:
            # 查询当前页数据
            select_sql = f"SELECT id, username, netease_user_id, status, is_admin, create_time FROM user WHERE deleted = 0{where_clause} LIMIT %s OFFSET %s"
            users = mysql.sql(select_sql, params + [size, offset])
            
            # 查询总记录数
            count_sql = f"SELECT COUNT(*) as total FROM user WHERE deleted = 0{where_clause}"
            total_count = mysql.sql(count_sql, params)[0]['total']
            
            # 计算总页数
            total_pages = (total_count + size - 1) // size
            
            # 记录搜索条件日志
            search_conditions = []
            if username:
                search_conditions.append(f"用户名: {username}")
            if netease_user_id:
                search_conditions.append(f"网易云ID: {netease_user_id}")
            if status is not None:
                search_conditions.append(f"状态: {status}")
            if is_admin is not None:
                search_conditions.append(f"是否管理员: {is_admin}")
            current_app.logger.info(f"管理员搜索用户成功，搜索条件: {', '.join(search_conditions)}，找到 {total_count} 个用户")
            
            return jsonify({
                'code': 200,
                'msg': '搜索用户成功',
                'data': {
                    'records': users,
                    'current': current,
                    'size': size,
                    'total': total_count,
                    'pages': total_pages
                }
            }), 200
    except Exception as e:
        current_app.logger.error(f"搜索用户错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500


# 管理员接口：获取单个用户的信息
@admin_bp.route('/users/<int:user_id>', methods=['GET'])
@admin_required
def get_single_user(user_id):
    """
    管理员获取单个用户的详细信息
    """
    try:
        with Mysql() as mysql:
            # 查询用户详细信息
            user = mysql.sql(
                '''SELECT id, username, netease_user_id, status, is_admin, create_time, update_time 
                 FROM user WHERE id = %s AND deleted = 0''',
                [user_id]
            )
            
            if not user:
                return jsonify({'message': '用户不存在'}), 404
            
            current_app.logger.info(f"管理员获取用户 {user_id} 的详细信息成功")
            return jsonify({
                'code': 200,
                'msg': '获取用户信息成功',
                'data': user[0]
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"管理员获取单个用户信息错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500


# 管理员接口：添加用户
@admin_bp.route('/users', methods=['POST'])
@admin_required
def add_user():
    """
    管理员添加新用户
    """
    try:
        # 获取当前管理员ID
        current_admin_id = session.get('user_id')
        
        # 获取请求数据
        data = request.get_json()
        if not data:
            return jsonify({
            'code': 400,
            'msg': '没有提供用户信息',
            'data': None
        }), 400
        
        # 验证必填字段
        username = data.get('username')
        password = data.get('password')
        
        
        if not username or len(username.strip()) == 0:
            return jsonify({
                'code': 400,
                'msg': '用户名不能为空',
                'data': None
            }), 400
        
        if not password or len(password) < 6:
            return jsonify({
                'code': 400,
                'msg': '密码长度不能少于6位',
                'data': None
            }), 400
        
        # 检查是否要添加管理员
        is_admin = data.get('is_admin', 0)
        if is_admin and current_admin_id != 1:
            return jsonify({
                'code': 403,
                'msg': '只有ID为1的管理员可以添加管理员',
                'data': None
            }), 403
        
        # 获取网易用户ID
        netease_user_id = data.get('netease_user_id')
        
        with Mysql() as mysql:
            # 检查用户名是否已存在
            existing_user = mysql.sql(
                "SELECT id FROM user WHERE username = %s AND deleted = 0",
                [username.strip()]
            )
            if existing_user:
                return jsonify({
                'code': 400,
                'msg': '用户名已存在',
                'data': None
            }), 400
            
            # 加密密码
            hashed_password = hash_password(password)
            
            # 添加用户
            mysql.sql(
                "INSERT INTO user (username, password, is_admin, netease_user_id) VALUES (%s, %s, %s, %s)",
                [username.strip(), hashed_password, is_admin, netease_user_id]
            )
            
            # 获取新添加的用户信息
            new_user = mysql.sql(
                "SELECT id, username, status, is_admin, netease_user_id, create_time FROM user WHERE username = %s",
                [username.strip()]
            )
            
            current_app.logger.info(f"管理员添加新用户 {username.strip()} 成功")
            return jsonify({
                'code': 200,
                'msg': '添加用户成功',
                'data': new_user[0]
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"管理员添加用户错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500


# 管理员接口：删除用户
@admin_bp.route('/users/<int:target_user_id>', methods=['DELETE'])
@admin_required
def delete_user(target_user_id):
    """
    管理员删除用户
    """
    try:
        # 防止删除自己
        current_user_id = session.get('user_id')
        if current_user_id == target_user_id:
            return jsonify({
                'code': 400,
                'msg': '不能删除自己',
                'data': None
            }), 400
            
        with Mysql() as mysql:
            # 检查用户是否存在
            user = mysql.sql(
                "SELECT id, is_admin FROM user WHERE id = %s AND deleted = 0",
                [target_user_id]
            )
            if not user:
                return jsonify({
                'code': 404,
                'msg': '用户不存在',
                'data': None
            }), 404
            
            # 检查要删除的用户是否是管理员
            if user[0]['is_admin'] == 1:
                # 只有ID为1的管理员可以删除其他管理员
                if current_user_id != 1:
                    return jsonify({
                        'code': 403,
                        'msg': '只有ID为1的管理员可以删除其他管理员',
                        'data': None
                    }), 403
            
            # 逻辑删除用户
            delete_sql = "UPDATE user SET deleted = 1 WHERE id = %s"
            result = mysql.sql(delete_sql, [target_user_id])
            
            # 检查删除用户是否成功
            if not (isinstance(result, tuple) and result[0] is not None and result[0] > 0):
                return jsonify({
                    'code': 500,
                    'msg': '删除用户失败',
                    'data': None
                }), 500
            
            # 删除用户的所有歌单
            delete_playlists_sql = "UPDATE playlist SET deleted = 1 WHERE user_id = %s"
            mysql.sql(delete_playlists_sql, [target_user_id])
            
            return jsonify({
                'code': 200,
                'msg': '删除用户成功',
                'data': None
            }), 200
    except Exception as e:
        current_app.logger.error(f"删除用户错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500


# 管理员接口：聚合修改用户信息（名称、密码、网易云ID、管理员权限、封禁状态）
@admin_bp.route('/users/<int:user_id>', methods=['PUT'])
@admin_required
def update_single_user(user_id):
    """
    管理员聚合修改用户信息的接口，支持同时或单独修改以下字段：
    - username: 用户名（必填，唯一）
    - password: 密码（必填）
    - netease_user_id: 网易云用户ID（可清空）
    - is_admin: 是否管理员（0或1）
    - status: 是否封禁（0或1，0表示正常，1表示封禁）
    """
    try:
        with Mysql() as mysql:
            # 获取当前管理员ID
            current_admin_id = session.get('user_id')
            
            # 检查用户是否存在
            user = mysql.sql(
                "SELECT id, username, is_admin FROM user WHERE id = %s AND deleted = 0",
                [user_id]
            )
            
            if not user:
                return jsonify({'code': 404, 'msg': '用户不存在', 'data': None}), 404
            
            # 检查要修改的用户是否是管理员
            if user[0]['is_admin'] == 1:
                # 只有ID为1的管理员可以修改其他管理员的信息
                if current_admin_id != 1:
                    return jsonify({
                        'code': 403,
                        'msg': '只有ID为1的管理员可以修改其他管理员的信息',
                        'data': None
                    }), 403
            
            # 获取请求数据
            data = request.get_json()
            if not data:
                return jsonify({
                'code': 400,
                'msg': '没有提供要修改的字段',
                'data': None
            }), 400
            
            # 提权只能由 ID=1 的超级管理员完成，避免普通管理员批量制造管理员
            if 'is_admin' in data and current_admin_id != 1:
                return jsonify({
                    'code': 403,
                    'msg': '只有ID为1的管理员可以修改管理员权限',
                    'data': None
                }), 403

            # 允许修改的字段列表
            allowed_fields = ['username', 'status', 'is_admin', 'password', 'netease_user_id']
            update_fields = []
            update_values = []
            
            # 构建更新语句
            for field, value in data.items():
                if field in allowed_fields:
                    # 特殊处理is_admin字段，确保它是整数0或1
                    if field == 'is_admin':
                        if value not in [0, 1]:
                            return jsonify({
                        'code': 400,
                        'msg': 'is_admin字段必须是0或1',
                        'data': None
                    }), 400
                        update_fields.append(f"{field} = %s")
                        update_values.append(value)
                    # 特殊处理status字段，确保它是整数0或1
                    elif field == 'status':
                        if value not in [0, 1]:
                            return jsonify({
                        'code': 400,
                        'msg': 'status字段必须是0或1',
                        'data': None
                    }), 400
                        update_fields.append(f"{field} = %s")
                        update_values.append(value)
                    # 处理username字段，确保不为空
                    elif field == 'username':
                        if not value or len(value.strip()) == 0:
                            return jsonify({
                            'code': 400,
                            'msg': '用户名不能为空',
                            'data': None
                        }), 400
                        # 检查新用户名是否已存在
                        existing_user = mysql.sql(
                            "SELECT id FROM user WHERE username = %s AND id != %s AND deleted = 0",
                            [value.strip(), user_id]
                        )
                        if existing_user:
                            return jsonify({
                            'code': 400,
                            'msg': '用户名已存在',
                            'data': None
                        }), 400
                        update_fields.append(f"{field} = %s")
                        update_values.append(value.strip())
                    # 处理password字段
                    elif field == 'password':
                        if not value or len(value.strip()) == 0:
                            return jsonify({
                            'code': 400,
                            'msg': '密码不能为空',
                            'data': None
                        }), 400
                        # 对密码进行哈希处理
                        hashed_password = hash_password(value.strip())
                        update_fields.append(f"{field} = %s")
                        update_values.append(hashed_password)
                    # 处理netease_user_id字段
                    elif field == 'netease_user_id':
                        if value == "":
                            # 允许清空网易云ID
                            update_fields.append(f"{field} = NULL")
                        else:
                            update_fields.append(f"{field} = %s")
                            update_values.append(value)
            
            if not update_fields:
                return jsonify({
                'code': 400,
                'msg': '没有提供有效的字段进行修改',
                'data': None
            }), 400
            
            # 添加用户ID到更新值列表
            update_values.append(user_id)
            
            # 执行更新
            update_query = f"UPDATE user SET {', '.join(update_fields)} WHERE id = %s AND deleted = 0"
            mysql.sql(update_query, update_values)
            
            # 获取更新后的用户信息
            updated_user = mysql.sql(
                '''SELECT id, username, netease_user_id, status, is_admin, create_time, update_time 
                 FROM user WHERE id = %s AND deleted = 0''',
                [user_id]
            )
            
            # 记录实际修改的字段
            current_app.logger.info(f"管理员更新用户 {user_id} 的信息成功，修改字段: {', '.join([field.split(' =')[0] for field in update_fields])}")
            return jsonify({
                'code': 200,
                'msg': '更新用户信息成功',
                'data': updated_user[0]
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"管理员更新用户信息错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500



# 管理员接口：封禁用户
@admin_bp.route('/users/<int:target_user_id>/ban', methods=['PUT'])
@admin_required
def ban_user(target_user_id):
    """
    管理员封禁用户
    """
    try:
        # 防止封禁自己
        current_user_id = session.get('user_id')
        if current_user_id == target_user_id:
            return jsonify({
                'code': 400,
                'msg': '不能封禁自己',
                'data': None
            }), 400
            
        with Mysql() as mysql:
            # 检查用户是否存在
            select_sql = "SELECT id, is_admin FROM user WHERE id = %s AND deleted = 0"
            user = mysql.sql(select_sql, [target_user_id])
            if not user:
                return jsonify({'code': 404, 'msg': '用户不存在', 'data': None}), 404
            if user[0].get('is_admin') and current_user_id != 1:
                return jsonify({'code': 403, 'msg': '只有ID为1的管理员可以封禁管理员', 'data': None}), 403

            # 封禁用户（status: 0=正常, 1=封禁）
            ban_sql = "UPDATE user SET status = 1 WHERE id = %s"
            result = mysql.sql(ban_sql, [target_user_id])

            # 检查封禁是否成功
            if not (isinstance(result, tuple) and result[0] is not None and result[0] > 0):
                return jsonify({'code': 500, 'msg': '封禁用户失败', 'data': None}), 500

            current_app.logger.info(f"管理员封禁用户成功: user_id={target_user_id}")
            return jsonify({
                'code': 200,
                'msg': '封禁用户成功',
                'data': None
            }), 200
    except Exception as e:
        current_app.logger.error(f"封禁用户错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500


# 管理员接口：解放用户
@admin_bp.route('/users/<int:target_user_id>/unban', methods=['PUT'])
@admin_required
def unban_user(target_user_id):
    """
    管理员解放用户
    """
    try:
        current_user_id = session.get('user_id')
        with Mysql() as mysql:
            # 检查用户是否存在
            select_sql = "SELECT id, is_admin FROM user WHERE id = %s AND deleted = 0"
            user = mysql.sql(select_sql, [target_user_id])
            if not user:
                return jsonify({'code': 404, 'msg': '用户不存在', 'data': None}), 404
            if user[0].get('is_admin') and current_user_id != 1:
                return jsonify({'code': 403, 'msg': '只有ID为1的管理员可以解封管理员', 'data': None}), 403
            
            # 解放用户（status: 0=正常）
            unban_sql = "UPDATE user SET status = 0 WHERE id = %s"
            result = mysql.sql(unban_sql, [target_user_id])
            
            # 检查解放用户是否成功
            if not (isinstance(result, tuple) and result[0] is not None and result[0] > 0):
                return jsonify({
                    'code': 500,
                    'msg': '解放用户失败',
                    'data': None
                }), 500
            
            return jsonify({
                'code': 200,
                'msg': '解放用户成功',
                'data': None
            }), 200
    except Exception as e:
        current_app.logger.error(f"解放用户错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500


# 管理员接口：设置用户为管理员
@admin_bp.route('/users/<int:target_user_id>/set_admin', methods=['PUT'])
@admin_required
def set_user_admin(target_user_id):
    """
    管理员设置用户为管理员
    """
    try:
        # 获取当前管理员ID
        current_admin_id = session.get('user_id')
        
        # 只有ID为1的管理员可以设置其他用户为管理员
        if current_admin_id != 1:
            return jsonify({
                'code': 403,
                'msg': '只有ID为1的管理员可以设置其他用户为管理员',
                'data': None
            }), 403
        
        with Mysql() as mysql:
            # 检查用户是否存在
            select_sql = "SELECT id FROM user WHERE id = %s AND deleted = 0"
            user = mysql.sql(select_sql, [target_user_id])
            if not user:
                return jsonify({'code': 404, 'msg': '用户不存在', 'data': None}), 404
            
            # 设置为管理员
            set_admin_sql = "UPDATE user SET is_admin = 1 WHERE id = %s"
            result = mysql.sql(set_admin_sql, [target_user_id])
            
            # 检查设置管理员是否成功
            if not (isinstance(result, tuple) and result[0] is not None and result[0] > 0):
                return jsonify({
                    'code': 500,
                    'msg': '设置用户为管理员失败',
                    'data': None
                }), 500
            
            return jsonify({
                'code': 200,
                'msg': '设置用户为管理员成功',
                'data': None
            }), 200
    except Exception as e:
        current_app.logger.error(f"设置用户为管理员错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500

# 管理员接口：解除管理员权限
@admin_bp.route('/users/<int:user_id>/remove-admin', methods=['POST'])
@admin_required
def remove_admin(user_id):
    """
    管理员解除指定用户的管理员权限
    """
    try:
        # 获取当前管理员ID
        current_admin_id = session.get('user_id')
        
        # 只有ID为1的管理员可以解除其他管理员的权限
        if current_admin_id != 1:
            return jsonify({
                'code': 403,
                'msg': '只有ID为1的管理员可以解除其他管理员的权限',
                'data': None
            }), 403
        
        with Mysql() as mysql:
            # 检查用户是否存在
            user = mysql.sql(
                "SELECT id, username, is_admin FROM user WHERE id = %s AND deleted = 0",
                [user_id]
            )
            
            if not user:
                return jsonify({'message': '用户不存在'}), 404
            
            # 检查用户是否是管理员
            if user[0]['is_admin'] != 1:
                return jsonify({
                'code': 400,
                'msg': '该用户不是管理员',
                'data': None
            }), 400
            
            # 检查是否是最后一个管理员
            admin_count = mysql.sql("SELECT COUNT(*) as count FROM user WHERE is_admin = 1 AND deleted = 0")[0]['count']
            if admin_count <= 1:
                return jsonify({
                'code': 400,
                'msg': '不能解除最后一个管理员的权限',
                'data': None
            }), 400
            
            # 解除管理员权限
            result = mysql.sql(
                "UPDATE user SET is_admin = 0 WHERE id = %s AND deleted = 0",
                [user_id]
            )
            
            # 检查解除管理员权限是否成功
            if not (isinstance(result, tuple) and result[0] is not None and result[0] > 0):
                return jsonify({
                    'code': 500,
                    'msg': '解除管理员权限失败',
                    'data': None
                }), 500
            
            current_app.logger.info(f"管理员解除用户 {user_id} 的管理员权限成功")
            return jsonify({
                'code': 200,
                'msg': '解除管理员权限成功',
                'data': None
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"管理员解除用户管理员权限错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500




# 管理员接口：获取所有歌单
@admin_bp.route('/playlists', methods=['GET'])
@admin_required
def get_all_playlists():
    """
    管理员获取所有歌单（分页查询）
    参数：
        current: 当前页码，默认1
        size: 每页数量，默认10
        name: 歌单名称模糊查询
        username: 创建人名称模糊查询
    """
    try:
        # 获取分页参数
        current = request.args.get('current', 1, type=int)
        size = request.args.get('size', 10, type=int)
        
        # 获取查询参数
        name = request.args.get('name')
        username = request.args.get('username')
        
        # 计算偏移量
        offset = (current - 1) * size
        
        with Mysql() as mysql:
            # 构建查询条件
            conditions = ["p.deleted=0"]
            params = []
            
            if name:
                conditions.append("p.name LIKE %s")
                params.append(f"%{name}%")
            
            if username:
                conditions.append("u.username LIKE %s")
                params.append(f"%{username}%")
            
            # 添加分页参数
            params.extend([size, offset])
            
            # 查询当前页数据
            playlists = mysql.sql(
                f'''SELECT p.id as playlist_id, p.user_id as id, u.username, p.name, p.cover_url, p.description, p.create_time, p.update_time,
                       COUNT(ps.song_id) as song_count
                FROM playlist p
                LEFT JOIN user u ON p.user_id = u.id
                LEFT JOIN playlist_song ps ON p.id = ps.playlist_id
                WHERE {' AND '.join(conditions)}
                GROUP BY p.id
                ORDER BY p.create_time DESC
                LIMIT %s OFFSET %s''',
                params
            )
            
            # 查询总记录数
            if conditions:
                count_sql = f"SELECT COUNT(*) as total FROM playlist p LEFT JOIN user u ON p.user_id = u.id WHERE {' AND '.join(conditions)}"
                total_count = mysql.sql(count_sql, params[:-2])[0]['total']  # 排除分页参数
            else:
                count_sql = "SELECT COUNT(*) as total FROM playlist WHERE deleted = 0"
                total_count = mysql.sql(count_sql)[0]['total']
            
            # 计算总页数
            total_pages = (total_count + size - 1) // size
            
            current_app.logger.info(f"管理员获取所有歌单成功: 用户ID {session.get('user_id')}，当前页 {current}，每页 {size} 条，共 {total_count} 个歌单")
            return jsonify({
                'code': 200,
                'msg': '获取所有歌单成功',
                'data': {
                    'records': playlists,
                    'current': current,
                    'size': size,
                    'total': total_count,
                    'pages': total_pages
                }
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"管理员获取所有歌单错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500


# 管理员接口：查看歌单内的歌曲（普通用户的 /user/playlist/<id> 有归属校验，管理员无法使用）
@admin_bp.route('/playlists/<int:playlist_id>/songs', methods=['GET'])
@admin_required
def get_playlist_songs(playlist_id):
    """管理员查看任意歌单中的歌曲列表"""
    try:
        with Mysql() as mysql:
            playlist = mysql.sql(
                "SELECT id, name FROM playlist WHERE id = %s AND deleted = 0",
                [playlist_id]
            )
            if not playlist:
                return jsonify({'code': 404, 'msg': '歌单不存在', 'data': None}), 404

            songs = mysql.sql(
                """SELECT ps.song_id, ps.add_time
                   FROM playlist_song ps
                   WHERE ps.playlist_id = %s
                   ORDER BY ps.add_time DESC""",
                [playlist_id]
            )

            # 批量获取歌曲详情；外部接口失败时降级为只显示歌曲 ID
            detail_map = {}
            if songs:
                try:
                    from apps.music import get_songs_detail
                    song_ids = [s['song_id'] for s in songs]
                    for i in range(0, len(song_ids), 50):
                        result = get_songs_detail(song_ids[i:i + 50])
                        songs_batch = result.get('songs') if result and result.get('code') == 200 else None
                        if isinstance(songs_batch, list):
                            for song in songs_batch:
                                if song and 'id' in song:
                                    detail_map[song['id']] = song
                except Exception as e:
                    current_app.logger.error(f"管理员获取歌单歌曲详情失败: {str(e)}")

            enriched = []
            for s in songs:
                d = detail_map.get(s['song_id'], {})
                enriched.append({
                    'song_id': s['song_id'],
                    'name': d.get('name') or f"歌曲ID: {s['song_id']}",
                    'artist': '/'.join([ar.get('name', '') for ar in d.get('ar', []) if ar.get('name')]) or '未知歌手',
                    'album': (d.get('al') or {}).get('name') or '-',
                    'add_time': s['add_time']
                })

            return jsonify({
                'code': 200,
                'msg': '获取歌单歌曲成功',
                'data': {'playlist': playlist[0], 'songs': enriched, 'total': len(enriched)}
            }), 200

    except Exception as e:
        current_app.logger.error(f"管理员查看歌单歌曲错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500


# 管理员接口：根据用户ID获取歌单
@admin_bp.route('/users/<int:user_id>/playlists', methods=['GET'])
@admin_required
def get_user_playlists(user_id):
    """
    管理员根据用户ID获取歌单
    """
    try:
        with Mysql() as mysql:
            # 检查用户是否存在
            user = mysql.sql("SELECT id, username FROM user WHERE id = %s AND deleted = 0", [user_id])
            if not user:
                return jsonify({'code': 404, 'msg': '用户不存在', 'data': None}), 404
            
            # 查询该用户的所有未被删除的歌单
            playlists = mysql.sql(
                '''SELECT p.id, p.user_id, u.username, p.name, p.cover_url, p.description, p.create_time, p.update_time,
                       COUNT(ps.song_id) as song_count
                FROM playlist p
                LEFT JOIN user u ON p.user_id = u.id
                LEFT JOIN playlist_song ps ON p.id = ps.playlist_id
                WHERE p.user_id = %s AND p.deleted=0
                GROUP BY p.id
                ORDER BY p.create_time DESC''',
                [user_id]
            )
            
            current_app.logger.info(f"管理员获取用户 {user_id} 的歌单成功，共 {len(playlists)} 个歌单")
            return jsonify({
                'code': 200,
                'msg': '获取用户歌单成功',
                'data': {
                    'user': user[0],
                    'playlists': playlists,
                    'total': len(playlists)
                }
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"管理员获取用户歌单错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500



# 管理员接口：删除歌单
@admin_bp.route('/playlists/<int:playlist_id>', methods=['DELETE'])
@admin_required
def delete_playlist(playlist_id):
    """
    管理员删除歌单
    """
    try:
        with Mysql() as mysql:
            # 检查歌单是否存在
            playlist = mysql.sql(
                "SELECT id, user_id FROM playlist WHERE id = %s AND deleted = 0",
                [playlist_id]
            )
            
            if not playlist:
                return jsonify({
                'code': 404,
                'msg': '歌单不存在',
                'data': None
            }), 404
            
            # 逻辑删除歌单
            mysql.sql(
                "UPDATE playlist SET deleted = 1 WHERE id = %s",
                [playlist_id]
            )
            
            # 删除歌单中的所有歌曲关联
            mysql.sql(
                "DELETE FROM playlist_song WHERE playlist_id = %s",
                [playlist_id]
            )
            
            current_app.logger.info(f"管理员删除歌单 {playlist_id} 成功")
            return jsonify({
                'code': 200,
                'msg': '删除歌单成功',
                'data': None
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"管理员删除歌单错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500




# 管理员接口：修改歌单信息
@admin_bp.route('/playlists/<int:playlist_id>', methods=['PUT'])
@admin_required
def update_playlist(playlist_id):
    """
    管理员修改歌单信息
    """
    try:
        with Mysql() as mysql:
            # 检查歌单是否存在
            playlist = mysql.sql(
                "SELECT id, user_id FROM playlist WHERE id = %s AND deleted = 0",
                [playlist_id]
            )
            
            if not playlist:
                return jsonify({'code': 404, 'msg': '歌单不存在', 'data': None}), 404
            
            # 获取请求数据
            data = request.get_json()
            if not data:
                return jsonify({
                'code': 400,
                'msg': '没有提供要修改的字段',
                'data': None
            }), 400
            
            # 允许修改的字段列表
            allowed_fields = ['name', 'cover_url', 'description']
            update_fields = []
            update_values = []
            
            # 构建更新语句
            for field, value in data.items():
                if field in allowed_fields:
                    # 处理name字段，确保不为空
                    if field == 'name':
                        if not value or len(value.strip()) == 0:
                            return jsonify({
                                'code': 400,
                                'msg': '歌单名称不能为空',
                                'data': None
                            }), 400
                        update_fields.append(f"{field} = %s")
                        update_values.append(value.strip())
                    # 处理cover_url和description字段，可以为空
                    else:
                        update_fields.append(f"{field} = %s")
                        update_values.append(value if value is not None else '')
            
            if not update_fields:
                return jsonify({
                'code': 400,
                'msg': '没有提供有效的字段进行修改',
                'data': None
            }), 400
            
            # 添加歌单ID到更新值列表
            update_values.append(playlist_id)
            
            # 执行更新
            update_query = f"UPDATE playlist SET {', '.join(update_fields)} WHERE id = %s AND deleted = 0"
            mysql.sql(update_query, update_values)
            
            # 获取更新后的歌单信息
            updated_playlist = mysql.sql(
                '''SELECT id, user_id, name, cover_url, description, create_time, update_time 
                 FROM playlist WHERE id = %s AND deleted = 0''',
                [playlist_id]
            )
            
            current_app.logger.info(f"管理员更新歌单 {playlist_id} 的信息成功")
            return jsonify({
                'code': 200,
                'msg': '更新歌单信息成功',
                'data': updated_playlist[0]
            }), 200
            
    except Exception as e:
        current_app.logger.error(f"管理员更新歌单信息错误: {str(e)}")
        return jsonify({'code': 500, 'msg': '系统错误，请稍后重试', 'data': None}), 500
