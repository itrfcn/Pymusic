"""系统设置：配置项元数据、持久化（MySQL）与运行时生效。

配置读取有两条通道：
1. current_config.XXX —— app.py 的防护中间件每请求读取类属性
2. app.config[...]    —— apps/music.py 的网易云 Cookie/音质、Flask 的 session 有效期

因此后台修改后必须同时更新这两处，才能做到不重启立即生效。
仅在启动期生效的项（TRUST_PROXY_HEADERS / LOG_LEVEL / AES_KEY）不纳入后台配置。
"""
import json
from datetime import timedelta

from config import current_config, Config
from apps.tool.Mysql import Mysql

# 后台可配置项：key / 标签 / 分组 / 输入类型 / 说明 / 取值范围或选项
# target='class' 写 current_config 类属性；target='app' 写 app.config
CONFIG_ITEMS = [
    # 网易云音乐
    dict(key='NETEASE_MUSIC_COOKIE', label='网易云 Cookie', group='网易云音乐', type='textarea', target='app',
         desc='用于解析需要登录才能访问的内容；留空则匿名请求'),
    dict(key='DEFAULT_MUSIC_QUALITY', label='默认音质', group='网易云音乐', type='select', target='app',
         options=['standard', 'higher', 'exhigh', 'lossless'],
         desc='歌曲播放默认请求的音质等级'),
    dict(key='METING_API_URL', label='Meting API 地址', group='网易云音乐', type='str', target='class',
         desc='Meting 解析通道的服务地址，可换成自建 Meting 服务（需以 / 结尾）'),
    dict(key='DEFAULT_PARSE_CHANNEL', label='默认解析通道', group='网易云音乐', type='select', target='class',
         options=['self', 'meting'], desc='打开音乐解析页时默认选中的通道：self=自建接口，meting=Meting 接口'),
    dict(key='DEFAULT_PARSE_METHOD', label='默认解析方式', group='网易云音乐', type='select', target='class',
         options=['link', 'playlist'], desc='打开音乐解析页时默认选中的解析方式：link=歌曲，playlist=歌单'),
    # 内容来源
    dict(key='HOT_PLAYLIST_SOURCE', label='热门歌单来源', group='内容来源', type='select', target='class',
         options=['upstream', 'manual'],
         desc='upstream=实时请求网易云接口；manual=使用后台「热门歌单」维护的本地配置'),
    # 会话
    dict(key='SESSION_LIFETIME_DAYS', label='登录有效期（天）', group='会话', type='int', target='app',
         min=1, max=365, desc='用户与管理员登录态的保持天数'),
    # 访问防护
    dict(key='IP_RATE_LIMIT_ENABLED', label='启用 IP 限流', group='访问防护', type='bool', target='class',
         desc='关闭后不再限制单 IP 的请求频率'),
    dict(key='IP_RATE_LIMIT_WINDOW', label='限流时间窗口（秒）', group='访问防护', type='int', target='class',
         min=5, max=3600, desc='统计请求数的滑动窗口长度'),
    dict(key='IP_RATE_LIMIT_AUTH', label='认证接口限流（次/窗口）', group='访问防护', type='int', target='class',
         min=1, max=10000, desc='登录等涉及凭据的接口，防止爆破'),
    dict(key='IP_RATE_LIMIT_API', label='普通接口限流（次/窗口）', group='访问防护', type='int', target='class',
         min=1, max=100000, desc='搜索、歌单等普通动态接口'),
    dict(key='MALICIOUS_REQUEST_DETECTION', label='启用恶意请求检测', group='访问防护', type='bool', target='class',
         desc='检测 SQL 注入 / XSS / 异常 UA 特征'),
    dict(key='BLOCK_UA_KEYWORDS', label='拦截的 UA 关键字', group='访问防护', type='list', target='class',
         desc='逗号分隔，命中即拦截（如 sqlmap,nmap）'),
    dict(key='IP_WHITELIST', label='IP 白名单', group='访问防护', type='list', target='class',
         desc='逗号分隔，白名单 IP 不受限流与恶意检测影响'),
    dict(key='IP_BLACKLIST', label='IP 黑名单', group='访问防护', type='list', target='class',
         desc='逗号分隔，黑名单 IP 直接拒绝访问'),
]

CONFIG_MAP = {item['key']: item for item in CONFIG_ITEMS}


def _cfg_class():
    """current_config 为 None 时回退到基类 Config"""
    return current_config or Config


MASKED_VALUE = '********'


def get_current_values():
    """返回当前生效值（用于后台展示；敏感凭据默认掩码）"""
    cls = _cfg_class()
    values = {}
    for item in CONFIG_ITEMS:
        key = item['key']
        if key == 'SESSION_LIFETIME_DAYS':
            days = getattr(cls, 'PERMANENT_SESSION_LIFETIME', timedelta(days=7)).days
            values[key] = days
        elif key == 'NETEASE_MUSIC_COOKIE':
            values[key] = MASKED_VALUE if getattr(cls, key, '') else ''
        else:
            values[key] = getattr(cls, key, '')
    return values


def normalize(key, value):
    """按配置项类型校验并转换输入，返回标准化值；非法值抛 ValueError"""
    item = CONFIG_MAP.get(key)
    if not item:
        raise ValueError(f'未知配置项: {key}')

    typ = item['type']
    if typ == 'bool':
        if isinstance(value, bool):
            return value
        if isinstance(value, (int, float)):
            return bool(value)
        text = str(value).strip().lower()
        if text in ('true', '1', 'yes', 'on'):
            return True
        if text in ('false', '0', 'no', 'off', ''):
            return False
        raise ValueError(f'{item["label"]} 必须是布尔值')
    if typ == 'int':
        try:
            num = int(str(value).strip())
        except (ValueError, TypeError):
            raise ValueError(f'{item["label"]} 必须是整数')
        low, high = item.get('min'), item.get('max')
        if low is not None and num < low or high is not None and num > high:
            raise ValueError(f'{item["label"]} 需在 {low} ~ {high} 之间')
        return num
    if typ == 'list':
        if isinstance(value, (list, tuple)):
            return [str(x).strip() for x in value if str(x).strip()]
        return [x.strip() for x in str(value).split(',') if x.strip()]
    if typ == 'select':
        text = str(value).strip()
        if text not in item['options']:
            raise ValueError(f'{item["label"]} 必须是 {", ".join(item["options"])} 之一')
        return text
    return str(value).strip()


def apply_config(key, value, app=None):
    """把配置值应用到运行时（类属性 + app.config 双通道）"""
    item = CONFIG_MAP[key]
    cls = _cfg_class()
    target_app = app  # 请求外（启动时）传入 app；请求内由调用方传 current_app

    if key == 'SESSION_LIFETIME_DAYS':
        lifetime = timedelta(days=value)
        cls.PERMANENT_SESSION_LIFETIME = lifetime
        setattr(cls, 'SESSION_LIFETIME_DAYS', value)
        if target_app is not None:
            target_app.config['PERMANENT_SESSION_LIFETIME'] = lifetime
        return

    setattr(cls, key, value)
    if target_app is not None:
        target_app.config[key] = value


def load_all():
    """从数据库读取已保存的配置"""
    with Mysql() as mysql:
        rows = mysql.sql('SELECT config_key, config_value FROM system_config')
    result = {}
    for row in (rows or []):
        try:
            result[row['config_key']] = json.loads(row['config_value'])
        except (ValueError, TypeError):
            continue
    return result


def load_and_apply(app):
    """应用启动时加载持久化配置并生效；表不存在或数据库异常时静默回退到默认值"""
    try:
        saved = load_all()
    except Exception as e:
        app.logger.warning(f'系统设置加载失败，使用环境变量默认值: {e}')
        return
    for key, value in saved.items():
        if key not in CONFIG_MAP:
            continue
        try:
            apply_config(key, normalize(key, value), app)
        except ValueError:
            continue
    if saved:
        app.logger.info(f'系统设置已从数据库加载 {len(saved)} 项')


def save_config(key, value):
    """持久化单项配置"""
    with Mysql() as mysql:
        mysql.sql(
            '''INSERT INTO system_config (config_key, config_value) VALUES (%s, %s)
               ON DUPLICATE KEY UPDATE config_value = VALUES(config_value), updated_at = CURRENT_TIMESTAMP''',
            [key, json.dumps(value, ensure_ascii=False)]
        )
