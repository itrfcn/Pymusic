import importlib.util
import json
import urllib.parse
from hashlib import md5
from random import randrange
from typing import Dict, List, Union
from dataclasses import dataclass
import requests
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from flask import Blueprint, request, jsonify, redirect, Response, current_app
from config import current_config

# ========== 全局配置 ==========
music = Blueprint('music', __name__, url_prefix="/music")
AES_KEY = getattr(current_config, 'NETEASE_MUSIC_AES_KEY', b"e82ckenh8dichen8")
REQUEST_TIMEOUT = getattr(current_config, 'REQUEST_TIMEOUT', 10)
MUSIC_LEVEL_MAP = {
    'standard': "标准音质",
    'higher': "较高音质",
    'exhigh': "极高音质",
    'lossless': "无损音质",
    'hires': "Hires音质",
    'sky': "沉浸环绕环绕声",
    'jyeffect': "高清环绕声",
    'jymaster': "超清母带"
}
# 只有已安装 Brotli 解码库时才声明 br，否则上游返回 br 压缩体无法被 requests 解压，
# 表现为 HTTP 200 + 二进制乱码（易被误判为风控）
_HAS_BROTLI = any(importlib.util.find_spec(name) for name in ('brotli', 'brotlicffi'))
ACCEPT_ENCODING = 'gzip, deflate, br' if _HAS_BROTLI else 'gzip, deflate'

# 基础请求头（包含两个请求头的共同字段）
BASE_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/2.10.2.200154',
    # 补充核心风控字段
    'Accept': 'application/json, text/plain, */*',
    'Accept-Encoding': ACCEPT_ENCODING,
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'Connection': 'keep-alive',
    'Origin': 'https://music.163.com',  # 适配跨域校验
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors'
}

# 通过合并BASE_HEADERS创建DEFAULT_HEADERS和WEB_HEADERS
# 默认请求头（基础版，Referer留空场景）
DEFAULT_HEADERS = BASE_HEADERS.copy()
DEFAULT_HEADERS.update({
    'Referer': '',
    'Sec-Fetch-Site': 'same-site',
    # 网易云客户端专属标识（降低风控概率）
    'X-Real-IP': '127.0.0.1',
    'X-Forwarded-For': '127.0.0.1'
})

# 网页版请求头（适配music.163.com接口）
WEB_HEADERS = BASE_HEADERS.copy()
WEB_HEADERS.update({
    'Referer': 'https://music.163.com/',
    'Host': 'music.163.com',  # 明确主机名，避免解析错误
    'Sec-Fetch-Site': 'same-origin',
    # 网易云网页版专属字段
    'DNT': '1',
    'Sec-Ch-Ua': '"Not/A)Brand";v="99", "Google Chrome";v="115", "Chromium";v="115"',
    'Sec-Ch-Ua-Mobile': '?0',
    'Sec-Ch-Ua-Platform': '"Windows"'
})

# ========== 数据模型 ==========
@dataclass
class SongInfo:
    id: int
    name: str
    pic_url: str
    artist: str
    album: str
    level: str
    size: str
    url: str
    lyric: str
    tlyric: str


# ========== 工具函数 ==========
def hex_digest(data: bytes) -> str:
    return "".join([hex(d)[2:].zfill(2) for d in data])


def hash_digest(text: str) -> bytes:
    return md5(text.encode("utf-8")).digest()


def hash_hex_digest(text: str) -> str:
    return hex_digest(hash_digest(text))


def parse_cookie(text: str) -> Dict[str, str]:
    if not text or not text.strip():
        return {}
    result = {}
    for item in text.strip().split(';'):
        # 缺少 '=' 的片段直接忽略，避免解包时 ValueError 导致解析接口 500
        if '=' not in item:
            continue
        key, value = item.split('=', 1)
        key = key.strip()
        if key:
            result[key] = value.strip()
    return result


def read_cookie() -> str:
    try:
        # 从配置文件中获取cookie
        cookie = current_app.config.get('NETEASE_MUSIC_COOKIE', '')
        if cookie:
            return cookie.strip()
        current_app.logger.warning("配置中未设置NETEASE_MUSIC_COOKIE")
        return ""
    except Exception as e:
        current_app.logger.error(f"读取Cookie配置失败：{str(e)}")
        return ""


def _parse_json_safe(resp, context: str) -> dict:
    """安全解析上游接口响应。

    网易云接口在被风控/限流时常返回 HTTP 200 + 空响应体或 HTML 页，
    直接 .json() 会抛 JSONDecodeError 导致接口 500。
    解析失败时记录响应片段（便于判断风控内容），返回统一错误结构。
    """
    try:
        return resp.json()
    except ValueError:
        body = (resp.text or '')[:200]
        content_encoding = resp.headers.get('Content-Encoding', '')
        hint = f'，Content-Encoding={content_encoding}（检查是否缺少对应解压库）' if content_encoding else ''
        current_app.logger.error(
            f"{context}：上游响应不是有效JSON{hint}，status={resp.status_code}，body={body!r}")
        return {"code": 502, "message": "音乐平台接口暂时不可用，请稍后重试或在系统设置中配置Cookie"}


def request_post(url: str, params: str, cookie: Dict[str, str]) -> Dict[str, Union[str, int]]:
    headers = DEFAULT_HEADERS.copy()
    cookies = {"os": "pc", "appver": "", "osver": "", "deviceId": "pyncm!"}
    cookies.update(cookie)

    try:
        response = requests.post(
            url, headers=headers, cookies=cookies, data={"params": params}, timeout=REQUEST_TIMEOUT
        )
        response.raise_for_status()
        return response.json()
    except requests.exceptions.Timeout:
        current_app.logger.error(f"请求超时：{url}")
        return {"code": 504, "message": "请求超时"}
    except requests.exceptions.RequestException as e:
        current_app.logger.error(f"请求失败：{url}，错误：{str(e)}")
        return {"code": 500, "message": f"请求失败：{str(e)}"}
    except json.JSONDecodeError:
        current_app.logger.error(f"响应解析失败：{url}")
        return {"code": 500, "message": "响应格式错误"}


def parse_song_id(ids: str) -> str:
    if not ids:
        return ""
    if '163cn.tv' in ids:
        try:
            response = requests.get(ids, allow_redirects=False, timeout=5)
            ids = response.headers.get('Location', ids)
        except requests.RequestException:
            current_app.logger.warning(f"短链接解析失败：{ids}")
    if 'music.163.com' in ids:
        id_start = ids.find('id=')
        if id_start != -1:
            ids = ids[id_start + 3:].split('&')[0]
    return ids.strip()


def format_file_size(size_bytes: int) -> str:
    if size_bytes <= 0:
        return "0B"
    units = ["B", "KB", "MB", "GB", "TB"]
    unit_index = 0
    size = size_bytes
    while size >= 1024 and unit_index < len(units) - 1:
        size /= 1024
        unit_index += 1
    return f"{size:.2f}{units[unit_index]}"


def get_music_level(level: str) -> str:
    return MUSIC_LEVEL_MAP.get(level, "未知音质")


def get_song_url(song_id: Union[str, int], level: str, cookies: Dict[str, str]) -> Dict[str, Union[str, int]]:
    url = "https://interface3.music.163.com/eapi/song/enhance/player/url/v1"
    if not song_id or not level:
        return {"code": 400, "message": "歌曲ID和音质不能为空"}

    config = {
        "os": "pc", "appver": "", "osver": "", "deviceId": "pyncm!",
        "requestId": str(randrange(20000000, 30000000))
    }
    payload = {
        'ids': [str(song_id)], 'level': level, 'encodeType': 'flac',
        'header': json.dumps(config)
    }
    if level == 'sky':
        payload['immerseType'] = 'c51'

    try:
        url_path = urllib.parse.urlparse(url).path.replace("/eapi/", "/api/")
        digest = hash_hex_digest(f"nobody{url_path}use{json.dumps(payload)}md5forencrypt")
        params_str = f"{url_path}-36cd479b6b5-{json.dumps(payload)}-36cd479b6b5-{digest}"

        padder = padding.PKCS7(algorithms.AES(AES_KEY).block_size).padder()
        padded_data = padder.update(params_str.encode('utf-8')) + padder.finalize()
        cipher = Cipher(algorithms.AES(AES_KEY), modes.ECB())
        encryptor = cipher.encryptor()
        encrypted_data = encryptor.update(padded_data) + encryptor.finalize()
        encrypted_params = hex_digest(encrypted_data)

        return request_post(url, encrypted_params, cookies)
    except Exception as e:
        current_app.logger.error(f"加密失败：{str(e)}")
        return {"code": 500, "message": f"加密失败：{str(e)}"}


def get_song_detail(song_id: Union[str, int]) -> Dict[str, Union[str, int, List]]:
    """获取单个歌曲详情
    
    Args:
        song_id: 歌曲ID
    
    Returns:
        包含歌曲详情的字典
    """
    return get_songs_detail([song_id])

def get_songs_detail(song_ids: List[Union[str, int]]) -> Dict[str, Union[str, int, List]]:
    """批量获取多个歌曲详情
    
    Args:
        song_ids: 歌曲ID列表
    
    Returns:
        包含所有歌曲详情的字典
    """
    url = "https://interface3.music.163.com/api/v3/song/detail"
    try:
        # 构建批量请求数据
        song_list = [{"id": str(song_id), "v": 0} for song_id in song_ids]
        data = {'c': json.dumps(song_list)}
        response = requests.post(url, data=data, headers=WEB_HEADERS, timeout=REQUEST_TIMEOUT)
        response.raise_for_status()
        return _parse_json_safe(response, "批量获取歌曲详情")
    except requests.RequestException as e:
        current_app.logger.error(f"批量获取歌曲详情失败，错误：{str(e)}")
        return {"code": 500, "message": f"批量获取详情失败：{str(e)}"}


def get_song_lyric(song_id: Union[str, int], cookies: Dict[str, str]) -> Dict[str, Union[str, int]]:
    url = "https://interface3.music.163.com/api/song/lyric"
    data = {
        'id': str(song_id), 'cp': 'false', 'tv': '0', 'lv': '0', 'rv': '0',
        'kv': '0', 'yv': '0', 'ytv': '0', 'yrv': '0'
    }
    try:
        response = requests.post(
            url, data=data, cookies=cookies, headers=WEB_HEADERS, timeout=REQUEST_TIMEOUT
        )
        response.raise_for_status()
        return _parse_json_safe(response, "获取歌词")
    except requests.RequestException as e:
        current_app.logger.error(f"获取歌词失败：{song_id}，错误：{str(e)}")
        return {"code": 500, "message": f"获取歌词失败：{str(e)}"}


# ========== 接口路由 ==========

# 解析接口
@music.route('/jx', methods=['GET', 'POST'])
def song_parse():
    song_ids = request.args.get('ids') or request.form.get('ids')
    url = request.args.get('url') or request.form.get('url')
    level = request.args.get('level') or request.form.get('level')
    type_ = request.args.get('type') or request.form.get('type')

    if not song_ids and not url:
        return jsonify({'error': '必须提供 ids 或 url 参数'}), 400
    if not level:
        return jsonify({'error': 'level参数不能为空'}), 400
    if not type_ or type_ not in ['text', 'down', 'json']:
        return jsonify({'error': 'type参数必须为 text/down/json'}), 400

    target_id = parse_song_id(song_ids) if song_ids else parse_song_id(url)
    if not target_id:
        return jsonify({'error': '无法解析歌曲ID'}), 400

    cookies = parse_cookie(read_cookie())
    url_data = get_song_url(target_id, level, cookies)

    if url_data.get('code') != 200:
        return jsonify({"status": 400, 'msg': url_data.get('message', '获取播放URL失败')}), 400
    data_list = url_data.get('data', [])
    if not data_list or not data_list[0].get('url'):
        # -110 = 上游要求登录/开通 VIP 才能拿到播放链接
        if data_list and data_list[0].get('code') == -110:
            return jsonify({"status": 403, 'msg': '该歌曲为 VIP / 需登录版权歌曲，请配置有效的网易云 Cookie 后再试'}), 403
        return jsonify({"status": 400, 'msg': '信息获取不完整'}), 400

    detail_data = get_song_detail(data_list[0]['id'])
    if detail_data.get('code') != 200:
        return jsonify({"status": 400, 'msg': detail_data.get('message', '获取歌曲详情失败')}), 400
    songs = detail_data.get('songs', [])
    if not songs:
        return jsonify({"status": 400, 'msg': '未找到歌曲信息'}), 400
    song = songs[0]

    lyric_data = get_song_lyric(data_list[0]['id'], cookies)
    lyric = (lyric_data.get('lrc') or {}).get('lyric', '')
    tlyric = (lyric_data.get('tlyric') or {}).get('lyric', '')

    song_info = SongInfo(
        id=data_list[0]['id'],
        name=song.get('name', '未知歌曲'),
        pic_url=song.get('al', {}).get('picUrl', ''),
        artist='/'.join([ar.get('name', '') for ar in song.get('ar', []) if ar.get('name')]),
        album=song.get('al', {}).get('name', '未知专辑'),
        level=get_music_level(data_list[0].get('level', '')),
        size=format_file_size(data_list[0].get('size', 0)),
        url=data_list[0]['url'],
        lyric=lyric,
        tlyric=tlyric
    )

    if type_ == 'text':
        html = (
            f'歌曲名称：{song_info.name}<br>'
            f'歌曲图片：{song_info.pic_url}<br>'
            f'歌手：{song_info.artist}<br>'
            f'专辑：{song_info.album}<br>'
            f'音质：{song_info.level}<br>'
            f'大小：{song_info.size}<br>'
            f'播放地址：{song_info.url}'
        )
        return Response(html, content_type='text/html; charset=utf-8')
    elif type_ == 'down':
        return redirect(song_info.url)
    elif type_ == 'json':
        return jsonify({
            "status": 200,
            "name": song_info.name,
            "pic": song_info.pic_url,
            "ar_name": song_info.artist,
            "al_name": song_info.album,
            "level": song_info.level,
            "size": song_info.size,
            "url": song_info.url,
            "lyric": song_info.lyric,
            "tlyric": song_info.tlyric
        })

# 搜索接口
@music.route('/search')
def search_song():
    # 从查询参数中获取搜索关键词和页码
    name = request.args.get('name', '', type=str)
    page = request.args.get('page', 0, type=int)
    if page < 0:
        page = 0
    offset = page * 30

    try:
        encoded_name = urllib.parse.quote(name)
        url = f'https://music.163.com/api/search/get?s={encoded_name}&type=1&limit=30&offset={offset}'
        response = requests.get(url, headers=WEB_HEADERS, timeout=REQUEST_TIMEOUT)
        response.raise_for_status()
        data = _parse_json_safe(response, "搜索音乐")
        if data.get('code') == 502:
            return jsonify(data), 502
        # 老搜索接口的 album 不含 picUrl，批量补真实封面（失败不影响搜索结果返回）
        songs = (data.get('result') or {}).get('songs') or []
        if songs:
            try:
                ids = [s.get('id') for s in songs if s.get('id')]
                detail = get_songs_detail(ids)
                pic_map = {
                    str(s.get('id')): (s.get('al') or {}).get('picUrl', '')
                    for s in (detail.get('songs') or []) if s.get('id')
                }
                for s in songs:
                    if isinstance(s.get('album'), dict) and not s['album'].get('picUrl'):
                        s['album']['picUrl'] = pic_map.get(str(s.get('id')), '')
            except Exception as e:
                current_app.logger.warning(f"搜索结果封面补充失败: {e}")
        return jsonify(data)
    except requests.RequestException as e:
        current_app.logger.error(f"搜索失败：关键词={name}，页码={page}，错误={str(e)}")
        return jsonify({"code": 500, "message": f"搜索失败：{str(e)}"}), 500

# 获取歌单详情接口
@music.route('/playlist/<int:sid>')
def get_playlist(sid: int):
    try:
        # 添加更多参数以获取完整歌曲列表
        url = f'https://music.163.com/api/playlist/detail?id={sid}'
        # 添加Cookie参数
        headers_with_cookie = WEB_HEADERS.copy()
        # 优先使用配置文件中的Cookie
        netease_cookie = current_app.config.get('NETEASE_MUSIC_COOKIE', '').strip()
        
        # 确保os=pc被添加到cookie中
        if netease_cookie:
            # 如果配置文件中有cookie，检查是否已包含os=pc
            # 分割cookie键值对，忽略大小写和空格
            cookie_pairs = netease_cookie.lower().split(';')
            has_os_pc = any(pair.strip().startswith('os=pc') for pair in cookie_pairs)
            
            if not has_os_pc:
                # 如果没有，添加os=pc到cookie中
                headers_with_cookie['Cookie'] = f'{netease_cookie}; os=pc'
            else:
                # 如果已有os=pc，直接使用配置文件中的cookie
                headers_with_cookie['Cookie'] = netease_cookie
        else:
            # 如果没有配置Cookie，使用默认的os=pc
            headers_with_cookie['Cookie'] = 'os=pc'
            current_app.logger.warning("使用默认Cookie，部分功能可能受限")
        response = requests.get(url, headers=headers_with_cookie, timeout=REQUEST_TIMEOUT)
        response.raise_for_status()
        return jsonify(_parse_json_safe(response, "获取歌单详情"))
    except requests.RequestException as e:
        current_app.logger.error(f"获取歌单失败：ID={sid}，错误={str(e)}")
        return jsonify({
            "code": 500,
            "message": f"获取歌单失败：{str(e)}"
        }), 500

# 获取网易云用户歌单接口
@music.route('/userlist/<int:uid>')
def userlist(uid: int):
    try:
        url = f'https://music.163.com/api/user/playlist/?offset=0&limit=100&uid={uid}'
        response = requests.get(url, headers=WEB_HEADERS, timeout=REQUEST_TIMEOUT)
        response.raise_for_status()
        return jsonify(_parse_json_safe(response, "获取用户歌单"))
    except requests.RequestException as e:
        current_app.logger.error(f"获取用户歌单失败：UID={uid}，错误={str(e)}")
        return jsonify({
            "code": 500,
            "message": f"获取用户歌单失败：{str(e)}"
        }), 500

# 获取歌曲播放URL接口
@music.route('/song/url/<int:song_id>')
def song_url(song_id: int):
    try:
        level = current_app.config.get('DEFAULT_MUSIC_QUALITY', 'standard')
        cookies = parse_cookie(read_cookie())
        url_data = get_song_url(song_id, level, cookies)

        if url_data and url_data.get('data') and url_data['data'][0].get('url'):
            return jsonify({
                "code": 200,
                "data": {
                    "id": url_data['data'][0].get('id'),
                    "url": url_data['data'][0].get('url'),
                    "br": url_data['data'][0].get('br'),
                    "size": url_data['data'][0].get('size'),
                    "level": url_data['data'][0].get('level'),
                    "encodeType": url_data['data'][0].get('encodeType')
                }
            })
        else:
            return jsonify({
                "code": 404,
                "message": "无法获取歌曲URL"
            }), 404
    except Exception as e:
        current_app.logger.error(f"获取歌曲URL接口错误：{str(e)}")
        return jsonify({
            "code": 500,
            "message": f"服务器内部错误: {str(e)}"
        }), 500

# 获取歌曲歌词接口
@music.route('/song/lyric/<int:song_id>')
def song_lyric(song_id: int):
    try:
        cookies = parse_cookie(read_cookie())
        data = get_song_lyric(song_id, cookies)

        lrc_text = data.get('lrc', {}).get('lyric', '') if isinstance(data.get('lrc'), dict) else ''
        tlyric_text = data.get('tlyric', {}).get('lyric', '') if isinstance(data.get('tlyric'), dict) else ''

        if not lrc_text and not tlyric_text:
            return jsonify({
                "code": 404,
                "message": "未找到歌词"
            }), 404

        return jsonify({
            "code": 200,
            "data": {
                "lrc": lrc_text,
                "tlyric": tlyric_text
            }
        })
    except Exception as e:
        current_app.logger.error(f"获取歌词接口错误：{str(e)}")
        return jsonify({
            "code": 500,
            "message": f"服务器内部错误: {str(e)}"
        }), 500

# 获取歌曲封面接口
@music.route('/song/cover/<int:song_id>')
def song_cover(song_id: int):
    try:
        song_info = get_song_detail(song_id)
        songs = (song_info.get('songs') or []) if isinstance(song_info, dict) else []
        pic_url = (songs[0].get('al') or {}).get('picUrl', '') if songs else ''
        if pic_url:
            return jsonify({
                "code": 200,
                "data": {"picUrl": pic_url}
            })
        return jsonify({
            "code": 404,
            "data": {"picUrl": "/static/img/placeholder.svg"}
        }), 404
    except Exception as e:
        current_app.logger.error(f"获取封面接口错误：{str(e)}")
        return jsonify({
            "code": 500,
            "data": {"picUrl": "/static/img/placeholder.svg"}
        }), 500

# 热门歌单：上游数据统一入口
def fetch_upstream_hot_playlists():
    """从网易云接口获取热门歌单列表；失败时抛异常。"""
    params = {
        'cat': '全部',
        'order': 'hot',
        'limit': 100,
        'offset': 0
    }
    resp = requests.get(
        'https://music.163.com/api/playlist/list',
        params=params,
        headers=WEB_HEADERS,
        timeout=REQUEST_TIMEOUT
    )
    resp.raise_for_status()
    data = _parse_json_safe(resp, "获取热门歌单")
    if data.get('code') == 502:
        raise ValueError('上游返回 502')
    return (data.get('result') or {}).get('playlists') or data.get('playlists') or []


def _hot_playlist_row_to_item(row):
    """把本地配置行转成与网易云接口一致的结构。"""
    tags_raw = (row.get('tags') or '').strip()
    tags = [t.strip() for t in tags_raw.split(',') if t.strip()]
    return {
        'id': row.get('netease_id'),
        'name': row.get('name'),
        'coverImgUrl': row.get('cover_url') or '/static/img/placeholder.svg',
        'playCount': row.get('play_count') or 0,
        'trackCount': row.get('track_count') or 0,
        'creator': {'nickname': row.get('creator') or '未知创作者'},
        'tags': tags,
    }


def _get_hot_playlist_rows(include_hidden: bool = True):
    """读取本地热门歌单配置；表不存在或数据库异常时返回 None。"""
    try:
        from apps.tool.Mysql import Mysql
        where = '' if include_hidden else 'WHERE status = 1'
        with Mysql() as mysql:
            return mysql.sql(
                f'''SELECT netease_id, name, cover_url, tags, creator, play_count, track_count, status
                    FROM hot_playlist {where}
                    ORDER BY sort_order ASC, id DESC'''
            ) or []
    except Exception as db_err:
        current_app.logger.warning(f"热门歌单本地配置读取失败: {db_err}")
        return None


# 获取热门歌单接口
@music.route('/hot_playlists')
def hot_playlists():
    try:
        source = str(getattr(current_config, 'HOT_PLAYLIST_SOURCE', 'upstream') or 'upstream').strip().lower()

        if source == 'manual':
            rows = _get_hot_playlist_rows(include_hidden=True)
            if rows is not None:
                visible = [r for r in rows if int(r.get('status') or 0) == 1]
                if rows and not visible:
                    # 本地已配置但全部隐藏：尊重要求，返回空列表
                    return jsonify({"code": 200, "playlists": []})
                if visible:
                    return jsonify({"code": 200, "playlists": [_hot_playlist_row_to_item(r) for r in visible]})
                # 本地一条配置都没有：回退上游，避免页面空白

        playlists = fetch_upstream_hot_playlists()

        # 上游模式下也要尊重「后台隐藏」的条目
        all_rows = _get_hot_playlist_rows(include_hidden=True) or []
        hidden_ids = {str(r.get('netease_id')) for r in all_rows if int(r.get('status') or 0) == 0}
        if hidden_ids:
            playlists = [p for p in playlists if str(p.get('id')) not in hidden_ids]

        return jsonify({
            "code": 200,
            "playlists": playlists
        })
    except Exception as e:
        current_app.logger.error(f"获取热门歌单错误：{str(e)}")
        return jsonify({
            "code": 500,
            "message": f"服务器内部错误: {str(e)}"
        }), 500


# 首页轮播图（管理员自定义）
@music.route('/home_banners')
def home_banners():
    try:
        from apps.tool.Mysql import Mysql
        with Mysql() as mysql:
            rows = mysql.sql(
                '''SELECT id, title, description, image_url, link_url
                   FROM home_banner WHERE status = 1
                   ORDER BY sort_order ASC, id DESC'''
            )
        return jsonify({'code': 200, 'banners': rows or []})
    except Exception as e:
        current_app.logger.error(f"获取首页轮播图失败: {str(e)}")
        return jsonify({'code': 500, 'message': '获取轮播图失败'}), 500


# 首页推荐歌单（管理员自定义）
@music.route('/home_playlists')
def home_playlists():
    try:
        from apps.tool.Mysql import Mysql
        with Mysql() as mysql:
            rows = mysql.sql(
                '''SELECT id, name, cover_url, description, netease_id, sort_order
                   FROM home_playlist WHERE status = 1
                   ORDER BY sort_order ASC, id DESC'''
            )
        return jsonify({'code': 200, 'playlists': rows or []})
    except Exception as e:
        current_app.logger.error(f"获取首页推荐歌单失败: {str(e)}")
        return jsonify({'code': 500, 'message': '获取推荐歌单失败'}), 500


# ========== Meting 解析通道 ==========

def _meting_base_url():
    """读取 Meting API 地址（后台系统设置可改）"""
    url = getattr(current_config, 'METING_API_URL', '') or \
        current_app.config.get('METING_API_URL', '')
    return url.strip().rstrip('/') + '/'


def _meting_request(params, timeout=15):
    """请求 Meting API，返回解析后的 JSON（列表接口）"""
    url = _meting_base_url()
    resp = requests.get(url, params=params, timeout=timeout,
                        headers={'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json'})
    resp.raise_for_status()
    return _parse_json_safe(resp, "Meting接口")


def _normalize_meting_track(item, index=0):
    """Meting 的 song/playlist 条目统一标准化（各部署返回字段略有差异）"""
    track_id = str(item.get('id') or '')
    if not track_id:
        # 从 url 参数里反解 id（部分 Meting 部署不返回 id 字段）
        m = __import__('re').search(r'[?&]id=([^&]+)', str(item.get('url', '')))
        track_id = m.group(1) if m else str(index)
    return {
        'id': track_id,
        'name': item.get('name') or item.get('title') or '未知歌曲',
        'artist': item.get('artist') or item.get('author') or '未知歌手',
        'album': item.get('album') or '未知专辑',
        'pic': item.get('pic') or item.get('cover') or '',
        'url': item.get('url') or '',
        'lrc': item.get('lrc') or ''
    }


@music.route('/meting')
def meting_parse():
    """Meting 通道解析：?type=song|playlist&id=xxx
    返回与解析页兼容的统一结构：{code, type, ...}
    """
    type_ = request.args.get('type', 'song')
    ident = (request.args.get('id') or '').strip()
    if not ident:
        return jsonify({'code': 400, 'message': '缺少 id 参数'}), 400

    try:
        data = _meting_request({'server': 'netease', 'type': type_, 'id': ident})
        if isinstance(data, dict) and (data.get('error') or data.get('code') in (500, 502)):
            return jsonify({
                'code': 502,
                'message': data.get('message') or data.get('error') or 'Meting 接口暂时不可用'
            }), 502
        if not isinstance(data, list):
            data = [data] if data else []

        tracks = [_normalize_meting_track(item, i) for i, item in enumerate(data)]
        if type_ == 'song':
            if not tracks:
                return jsonify({'code': 404, 'message': '未找到歌曲'}), 404
            return jsonify({'code': 200, 'type': 'song', 'song': tracks[0]})
        return jsonify({
            'code': 200, 'type': 'playlist', 'tracks': tracks,
            'playlist': {'id': ident, 'name': f'Meting 歌单 {ident}',
                         'trackCount': len(tracks), 'coverImgUrl': tracks[0]['pic'] if tracks else '',
                         'creator': {'nickname': 'Meting'}}
        })
    except Exception as e:
        current_app.logger.error(f"Meting 解析失败 type={type_} id={ident}: {e}")
        return jsonify({'code': 500, 'message': f'Meting 解析失败: {e}'}), 500


@music.route('/meting/audio')
def meting_audio():
    """Meting 通道：?id=歌曲ID&type=url|lrc|pic
    type=url 返回 302 让浏览器直连网易云 CDN（支持进度拖动）；lrc/pic 由服务器代理。
    """
    ident = (request.args.get('id') or '').strip()
    subtype = request.args.get('type', 'url')
    if not ident or subtype not in ('url', 'lrc', 'pic'):
        return 'bad request', 400
    try:
        target = _meting_base_url()
        params = {'server': 'netease', 'type': subtype, 'id': ident}

        if subtype == 'url':
            # Meting 的 type=url 会 302 到网易云 CDN。直接把 302 转给浏览器，
            # 让播放器直连 CDN（支持 Range 请求，进度条可拖动），不再由服务器中转音频流。
            resp = requests.get(target, params=params, allow_redirects=False,
                                timeout=REQUEST_TIMEOUT, headers={'User-Agent': 'Mozilla/5.0'})
            location = resp.headers.get('Location') if 300 <= resp.status_code < 400 else None
            if not location and resp.ok:
                try:
                    payload = resp.json()
                    if isinstance(payload, list) and payload:
                        payload = payload[0]
                    if isinstance(payload, dict):
                        location = payload.get('url') or ''
                except ValueError:
                    pass
            resp.close()
            if location:
                return redirect(location, code=302)
            current_app.logger.error(f"Meting 未返回播放地址 id={ident}")
            return 'audio url not found', 502

        resp = requests.get(target, params=params, stream=True, timeout=REQUEST_TIMEOUT,
                            allow_redirects=True, headers={'User-Agent': 'Mozilla/5.0'})
        resp.raise_for_status()
        content_type = resp.headers.get('Content-Type', '')
        if subtype == 'lrc':
            content = resp.content
            resp.close()
            return Response(content, content_type='text/plain; charset=utf-8')
        content = resp.content
        resp.close()
        return Response(content, content_type=content_type or 'image/jpeg')
    except Exception as e:
        current_app.logger.error(f"Meting 音频代理失败 id={ident}: {e}")
        return 'audio proxy failed', 502