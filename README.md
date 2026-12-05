# Pymusic - 在线音乐播放平台

## 📖 项目概述

Pymusic是一个基于Flask框架开发的现代化在线音乐播放平台，集成了网易云音乐API，提供完整的音乐播放、解析、用户管理和数据分析功能。后端使用Flask提供RESTful API，前端（含管理后台）使用原生HTML/CSS/JavaScript构建，无前端构建流程、无第三方前端框架依赖。

## 🎨 设计理念

- **用户体验优先**：简洁直观的界面设计，流畅的音乐播放体验
- **模块化架构**：采用Flask蓝图实现功能模块分离，便于维护和扩展
- **安全性第一**：全面的安全防护措施，包括IP访问限制、CSRF校验、SQL注入检测和XSS防护
- **数据驱动决策**：丰富的数据分析功能，帮助管理员了解用户行为和系统性能

## 🎯 项目目标

- **完整音乐解决方案**：提供全方位的在线音乐播放服务
- **个性化体验**：打造专属的用户音乐推荐和播放体验
- **可扩展架构**：构建灵活的前后端分离系统，支持功能扩展
- **管理数据分析**：提供全面的管理工具和数据分析功能
- **稳定安全保障**：确保系统的高可用性、安全性和稳定性


## 🌟 项目特色

### 核心功能
- **音乐播放**：集成网易云音乐API，支持歌曲搜索、播放、歌词展示、沉浸式歌词页
- **音乐解析**：支持歌曲ID、歌单链接等多种形式的解析，可转存解析结果到个人歌单
- **用户系统**：完整的注册、登录、个人信息管理功能
- **用户歌单**：创建、编辑、删除个性化歌单，支持添加/移除歌曲
- **播放历史**：自动记录用户播放历史（按歌曲去重），支持查看、删除单条、一键清空
- **歌单同步**：自动同步网易云音乐用户的歌单到平台
- **播放列表**：底部播放器自带播放列表面板，支持顺序/随机/单曲循环等播放模式
- **首页运营位**：管理员可在后台配置首页轮播图与推荐歌单
- **热门歌单管理**：后台可维护热门歌单本地配置（增删改/排序/显示隐藏），支持一键从网易云同步；来源可切换 `upstream`（实时拉取网易云）或 `manual`（本地配置优先），隐藏项对所有来源生效
- **系统设置**：后台分组标签页方式配置运行参数（解析通道/方式、热门歌单来源、限流、黑白名单等），切换分组不丢失未保存修改，保存立即生效
- **管理后台**：原生 JS 实现的轻量管理界面（8个页面：仪表盘/用户管理/歌单管理/首页轮播/首页推荐/热门歌单/账号设置/系统设置）
- **数据分析**：用户增长、网站访问量等多维度数据统计和可视化

### 技术亮点
- **模块化设计**：使用Flask蓝图实现功能模块分离，便于扩展和维护
- **安全防护**：IP访问频率限制、SQL注入检测、XSS防护、全站CSRF校验等多重安全机制
- **响应式布局**：适配不同设备屏幕，提供一致的用户体验
- **数据持久化**：MySQL数据库存储用户数据和播放记录，确保数据安全
- **环境配置**：支持.env文件配置多环境（开发、测试、生产）
- **日志系统**：完整的日志记录和分析，便于问题排查和系统监控
- **性能优化**：数据库连接池、歌曲详情多级缓存、批量接口聚合，提升系统性能
- **可视化分析**：使用图表库展示用户增长趋势、播放统计等数据
- **数据清理**：定时清理过期数据，保持数据库清洁和系统性能

## 🛠️ 技术栈

### 后端技术
| 技术/框架 | 版本 | 用途 | 选型理由 |
|---------|------|------|---------|
| Python | 3.8+ | 开发语言 | 简单易学、生态丰富、适合Web开发 |
| Flask | 3.0.3 | Web框架 | 轻量级、灵活、易于扩展 |
| PyMySQL | 1.1.2 | MySQL驱动 | 纯Python实现、高性能、稳定 |
| DBUtils | 3.1.2 | 数据库连接池 | PooledDB连接复用，避免频繁建连开销 |
| Flask-CORS | 6.0.2 | 跨域资源共享支持 | 解决前后端分离架构中的跨域问题 |
| Flask-WTF | 1.2.1 | CSRF 保护 | 全站状态变更接口的 CSRF 校验 |
| APScheduler | 3.11.1 | 定时任务调度 | 实现定时数据清理、任务调度 |
| requests | 2.28.2 | HTTP客户端 | 调用网易云音乐API与Meting接口 |
| python-dotenv | 1.2.1 | 环境变量管理 | 方便管理多环境配置 |

### 前端技术
| 技术/框架 | 版本 | 用途 | 选型理由 |
|---------|------|------|---------|
| HTML5 | - | 页面结构 | 语义化标签、增强的表单控件 |
| CSS3 | - | 页面样式 | 响应式布局、动画效果、CSS变量主题 |
| JavaScript (ES6+) | - | 交互逻辑 | 现代JavaScript特性、简洁语法，零构建依赖 |

### 数据库
| 数据库 | 版本 | 用途 | 选型理由 |
|-------|------|------|---------|
| MySQL | 5.7+ | 数据存储 | 成熟稳定、高性能、广泛使用 |



## 📁 项目结构

```
Pymusic/
├── apps/                    # 应用模块
│   ├── tool/               # 工具类
│   │   ├── auth_decorators.py  # 登录/管理员权限装饰器
│   │   ├── Mysql.py        # MySQL数据库工具（连接池）
│   │   ├── security.py     # 安全防护（IP限流、注入/XSS检测）
│   │   └── system_config.py # 系统配置读取（数据库配置覆盖环境变量）
│   ├── admin.py            # 管理后台模块
│   ├── analytics.py        # 数据分析模块
│   ├── clean_history_data.py # 历史数据清理
│   ├── music.py            # 音乐核心功能模块
│   └── user.py             # 用户模块
├── static/                 # 静态资源
│   ├── css/               # CSS文件
│   ├── img/               # 图片资源
│   └── js/                # JavaScript文件（每个页面对应一个JS）
├── templates/              # 模板文件
│   ├── admin/             # 管理后台模板
│   ├── partials/          # 页面片段（发现/排行榜/播放历史/音乐解析等）
│   ├── user/              # 用户相关模板（登录/注册/资料编辑）
│   ├── 404.html           # 404页面
│   ├── 500.html           # 500页面
│   └── index.html         # 主页（SPA骨架）
├── app.py                 # 应用入口
├── config.py              # 配置文件
├── database_schema.sql    # 数据库结构（含默认轮播图初始数据）
├── requirements.txt       # 依赖列表
├── .env.example           # 环境变量示例
├── .gitignore             # Git忽略文件
└── LICENSE                # 许可证
```

## 🚀 安装部署

### 环境要求
- Python 3.8+
- MySQL 5.7+

### 安装步骤

1. **克隆项目**
   ```bash
   git clone https://github.com/itrfcn/Pymusic.git
   cd Pymusic-main
   ```

2. **创建虚拟环境**
   ```bash
   python -m venv venv
   # Windows
   venv\Scripts\activate
   # Linux/macOS
   source venv/bin/activate
   ```

3. **安装依赖**
   ```bash
   pip install -r requirements.txt
   ```
**注意事项**：
- 建议使用虚拟环境（virtualenv或conda）安装依赖，避免与系统Python环境冲突
- 如果安装过程中遇到依赖冲突或其他问题，请参考附录中的"故障排除"部分

4. **配置环境变量**
   ```bash
   cp .env.example .env
   # 根据注释修改.env文件中的参数
   ```

5. **初始化数据库**
   ```bash
   # 创建数据库
   mysql -u root -p -e "CREATE DATABASE music;"
   # 导入数据库结构（含首页轮播图默认数据）
   mysql -u root -p music < database_schema.sql
   ```

6. **启动应用**
   ```bash
   # 开发模式
   flask run
   ```


## 🛡️ 环境变量配置

| 变量名 | 类型 | 默认值 | 描述 | 示例值 |
|-------|------|------|------|------|
| SECRET_KEY | string | dev-secret-key-for-development | Flask会话加密密钥 | 8a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0 |
| FLASK_DEBUG | boolean | True | 是否启用调试模式 | True |
| HOST | string | 0.0.0.0 | 服务器主机地址 | 0.0.0.0 |
| PORT | integer | 5000 | 服务器端口 | 8080 |
| ADMIN_PATH | string | /_mgr_5d8a2f | 管理后台访问路径前缀（隐藏入口） | /_my_admin_9x7k |
| DB_HOST | string | localhost | 数据库主机地址 | 127.0.0.1 |
| DB_PORT | integer | 3306 | 数据库端口 | 3306 |
| DB_USER | string | root | 数据库用户名 | root |
| DB_PASSWORD | string | - | 数据库密码 | my-secret-password |
| DB_NAME | string | music | 数据库名称 | music |
| NETEASE_MUSIC_COOKIE | string | - | 网易云音乐Cookie | __remember_me=xxx; MUSIC_U=xxx; |
| DEFAULT_MUSIC_QUALITY | string | standard | 默认音质 | standard / higher / exhigh / lossless / hires / sky / jyeffect / jymaster |
| METING_API_URL | string | https://api.qijieya.cn/meting/ | Meting 解析通道服务地址 | 可换成自建 Meting |
| DEFAULT_PARSE_CHANNEL | string | self | 解析页默认通道 | self / meting |
| DEFAULT_PARSE_METHOD | string | link | 解析页默认方式 | link / playlist |
| LOG_LEVEL | string | INFO | 日志级别 | INFO |
| LOG_FILE | string | logs/app.log | 日志文件路径 | logs/app.log |
| IP_RATE_LIMIT_ENABLED | boolean | True | 是否启用IP访问限制 | True |
| IP_RATE_LIMIT_AUTH | integer | 20 | 认证类接口每窗口最大请求数 | 20 |
| IP_RATE_LIMIT_API | integer | 300 | 普通动态接口每窗口最大请求数 | 300 |
| IP_RATE_LIMIT_WINDOW | integer | 60 | 时间窗口（秒） | 60 |

> 提示：部分运行参数（如音乐解析默认通道/方式、热门歌单来源）可在管理后台「系统设置」页配置，存于 `system_config` 表并优先于环境变量默认值。

### 管理后台访问路径

管理后台的入口由 `ADMIN_PATH` 环境变量控制（默认 `/_mgr_5d8a2f`）：

- 后台页面：`http://你的域名/{ADMIN_PATH}/`（如 `/_mgr_5d8a2f/`）
- 后台 API：`http://你的域名/{ADMIN_PATH}/users`、`/{ADMIN_PATH}/settings` 等
- 用户侧的管理相关接口都挂在这个前缀下，网站前台没有指向后台的可见链接，属于隐藏入口

**建议部署时改成只有你知道的随机值**（必须以 `/` 开头，例如 `/_my_admin_9x7k`），修改后重启服务生效。API 文档、日志和错误页都不会暴露该路径。

## 📝 API文档

### 音乐相关API

#### 搜索音乐
```
GET /music/search?name={关键词}&page={页码}
```
搜索结果会自动批量补充真实专辑封面（`album.picUrl`）。每页固定 30 条，`page` 从 0 开始。

#### 解析音乐（自建通道）
```
GET /music/jx?ids={song_id}&level={音质}&type={返回类型}
```
参数说明：
- `ids` / `url`：二选一，支持歌曲ID或分享链接（自动提取ID）
- `level`：可选值为 `standard`（标准音质）、`higher`（较高）、`exhigh`（极高）、`lossless`（无损）、`hires`（Hi-Res）、`sky`（沉浸环绕声）、`jyeffect`（高清环绕声）、`jymaster`（超清母带）
- `type`：可选值为 `json`（返回JSON格式）、`text`（文本格式）、`down`（302跳转音乐资源）
- VIP/需登录版权歌曲：未配置有效 Cookie 时返回 `403`，提示需配置网易云 Cookie

#### 获取歌单详情
```
GET /music/playlist/{playlist_id}
```

#### 获取歌曲播放URL
```
GET /music/song/url/{song_id}
```

#### 获取歌曲歌词
```
GET /music/song/lyric/{song_id}
```

#### 获取歌曲封面
```
GET /music/song/cover/{song_id}
```

#### Meting 解析接口
```
GET /music/meting?type=song|playlist&id={id}
```
Meting 通道解析，返回结构与 `/music/jx` 不同；是否可解析 VIP 歌曲取决于 Meting 服务配置。

#### Meting 音频/歌词/封面代理
```
GET /music/meting/audio?id={song_id}&type=url|lrc|pic
```
`type=url` 返回 302 直连网易云 CDN（支持 Range 拖动进度），`lrc` 返回歌词文本，`pic` 返回封面图。

#### 热门歌单
```
GET /music/hot_playlists
```
来源由后台「系统设置 → 热门歌单来源」控制：`upstream` 实时拉取网易云，`manual` 使用后台维护的本地配置（本地为空时回退上游）。后台标记为隐藏的歌单对所有来源生效。

### 用户相关API

#### 用户登录
```
POST /user/login
```

#### 用户注册
```
POST /user/register
```

#### 获取个人信息
```
GET /user/profile
```

#### 保存播放历史
```
POST /user/save_history  # body: { "song_id": 123 }
```
按 `(user_id, song_id)` 去重，重复播放仅更新播放时间。

#### 获取播放历史
```
GET /user/get_history?page=1&page_size=1000
```
返回歌曲详情（名称/歌手/封面/专辑/时长）已丰富的历史列表。

#### 删除单条播放历史
```
DELETE /user/history/{song_id}
```

#### 清空播放历史
```
DELETE /user/history
```

## 🔧 核心功能模块

### 1. 用户模块 (apps/user.py)

用户模块负责处理用户注册、登录、个人信息管理、播放历史等功能。

```python
# 用户蓝图注册
user = Blueprint('user', __name__, url_prefix='/user')
```

**主要功能**：
- 用户注册/登录/注销
- 个人信息管理（用户名、密码修改）
- 播放历史管理（记录/查询/删除单条/清空）
- 播放列表管理

**核心函数**：
- `login()`：处理用户登录请求，验证用户名和密码
- `register()`：处理用户注册请求，创建新用户
- `save_play_history()`：保存播放历史（唯一约束原子去重）
- `get_play_history()`：获取播放历史，批量获取歌曲详情并带缓存
- `delete_history_item()`：删除单条播放历史
- `clear_history()`：清空当前用户全部播放历史
- `create_playlist()`：创建新的播放列表
- `update_playlist()`：更新播放列表信息
- `delete_playlist()`：删除播放列表

**实现细节**：
- 使用Flask-WTF提供全站CSRF保护（前端通过 X-CSRFToken 头携带 token）
- 使用werkzeug.security进行密码加密
- 会话管理基于Flask原生session（`session['user_id']`），配合 `login_required` 装饰器保护接口

### 2. 音乐模块 (apps/music.py)

音乐模块负责处理音乐搜索、播放、歌词获取等功能，集成了网易云音乐API。

```python
# 音乐蓝图注册
music = Blueprint('music', __name__, url_prefix="/music")
```

**主要功能**：
- 歌曲搜索（自动补充真实专辑封面）
- 歌曲详情获取（单个/批量）
- 音乐播放URL获取，支持多种音质
- 歌词获取（原文+翻译）
- 歌单同步
- Meting 音频/歌词/封面代理

**核心函数**：
- `search_song()`：搜索歌曲，调用网易云音乐API获取搜索结果并批量补充封面
- `get_songs_detail()`：批量获取歌曲详情（一次最多50首），降低外部请求次数
- `song_url()`：获取歌曲播放URL，支持多种音质
- `song_lyric()`：获取歌曲歌词，支持原文和翻译
- `song_cover()`：获取歌曲封面
- `meting_audio()`：Meting 音频流代理

**实现细节**：
- 使用AES加密处理网易云音乐API请求
- 缓存API请求结果，减少重复请求
- 处理API返回数据，转换为前端需要的格式

### 3. 管理模块 (apps/admin.py)

管理模块为管理员提供用户管理、歌单管理、首页运营位配置、热门歌单配置和系统设置等功能。

```python
# 管理蓝图注册
admin_bp = Blueprint('admin', __name__, url_prefix='/admin')
```

**主要功能**：
- 管理员登录
- 用户管理（查看、编辑、禁用、删除）
- 歌单管理（查看、编辑、删除）
- 首页轮播图管理（增删改、排序）
- 首页推荐歌单管理（增删改、排序）
- 热门歌单管理（本地配置增删改、排序、显示隐藏、一键同步上游）
- 系统设置（分组标签页可视化配置，保存立即生效）

**核心函数**：
- `admin_login()`：管理员登录，验证管理员账号和密码
- `get_users()`：获取用户列表，支持分页和筛选
- `update_user()`：更新用户信息，包括状态和权限
- `delete_user()`：删除用户，使用软删除机制
- `get_playlists()`：获取歌单列表，支持分页和筛选
- `delete_playlist()`：删除违规歌单
- 首页轮播/推荐歌单的增删改查接口
- `/admin/settings`：系统配置读写

**实现细节**：
- 使用管理员权限装饰器（`admin_required`）保护管理接口
- 实现用户和歌单的软删除机制
- 支持批量操作和筛选功能

### 4. 数据分析模块 (apps/analytics.py)

数据分析模块提供用户增长、网站访问量等多维度数据统计功能。

```python
# 数据分析蓝图注册
analytics_bp = Blueprint('analytics', __name__, url_prefix='/analytics')
```

**主要功能**：
- 用户增长分析
- 网站访问量分析
- 播放统计分析

**核心函数**：
- `analyze_user_growth()`：分析用户增长趋势，按日/周/月统计
- `analyze_website_visits()`：分析网站访问量，包括总访问量和每日访问量
- `analyze_play_statistics()`：分析播放统计数据，包括最受欢迎的歌曲和歌手

**实现细节**：
- 读取系统日志文件分析访问量（只统计动态请求，静态资源不计入访问量/路径/IP统计）
- 使用数据库查询统计用户和播放数据
- 支持自定义时间范围查询

### 5. 工具类 (apps/tool/)

#### Mysql.py

数据库操作工具类，封装了MySQL数据库的连接和操作方法。

**主要功能**：
- 数据库连接池管理（DBUtils PooledDB）
- SQL查询执行（参数化）
- 事务处理

**核心方法**：
- `select(sql, param, limit)`：执行查询操作，返回字典元组（`limit=0` 表示全部）
- `update(sql, param)`：执行写操作，返回 `(受影响行数, lastrowid)`
- `sql(sql, param)`：按语句首关键字自动分发到 select/update
- `__enter__()` / `__exit__()`：上下文管理器，自动归还连接

**实现细节**：
- 使用连接池管理数据库连接（DictCursor，结果自动转字典）
- 失败自动回滚并抛出异常
- 全站参数化查询防SQL注入

#### auth_decorators.py

权限校验装饰器：
- `login_required`：校验 `session['user_id']`，未登录重定向登录页
- `admin_required`：校验管理员身份

#### security.py

安全防护工具：IP访问频率限制、SQL注入/XSS特征检测、异常User-Agent拦截等。

#### system_config.py

系统配置读取：优先读取 `system_config` 表中的后台配置，未配置时回退到环境变量默认值。

## 📊 数据库设计

### 数据模型关系图

```
首页轮播图表 (home_banner)
首页推荐歌单表 (home_playlist)
热门歌单表 (hot_playlist)
系统设置表 (system_config)

用户表 (user) ←─── 播放历史表 (play_history)
      ↓
歌单表 (playlist) ←─── 歌单歌曲表 (playlist_song)
```

### 首页轮播图表 (home_banner)

| 字段名 | 类型 | 约束 | 描述 |
|-------|------|------|------|
| id | INT | PRIMARY KEY AUTO_INCREMENT | 主键 |
| title | VARCHAR(100) | NOT NULL | 轮播图标题 |
| description | TEXT | NULL | 描述文字 |
| image_url | TEXT | NOT NULL | 图片地址 |
| link_url | VARCHAR(255) | NULL | 跳转链接 |
| sort_order | INT | DEFAULT 0 | 排序权重（越小越靠前） |
| status | TINYINT(1) | DEFAULT 1 | 状态（1:启用，0:停用） |
| create_time | TIMESTAMP | DEFAULT CURRENT_TIMESTAMP | 创建时间 |

> 建表时自动插入3张默认轮播图数据。

### 首页推荐歌单表 (home_playlist)

| 字段名 | 类型 | 约束 | 描述 |
|-------|------|------|------|
| id | INT | PRIMARY KEY AUTO_INCREMENT | 主键 |
| name | VARCHAR(100) | NOT NULL | 歌单名称 |
| cover_url | TEXT | NULL | 封面地址 |
| description | TEXT | NULL | 描述 |
| netease_id | VARCHAR(64) | NOT NULL | 网易云歌单ID |
| sort_order | INT | DEFAULT 0 | 排序权重 |
| status | TINYINT(1) | DEFAULT 1 | 状态 |
| create_time | TIMESTAMP | DEFAULT CURRENT_TIMESTAMP | 创建时间 |

### 系统设置表 (system_config)

| 字段名 | 类型 | 约束 | 描述 |
|-------|------|------|------|
| config_key | VARCHAR(64) | PRIMARY KEY | 配置键 |
| config_value | TEXT | NOT NULL | 配置值 |
| updated_at | TIMESTAMP | ON UPDATE CURRENT_TIMESTAMP | 更新时间 |

### 热门歌单表 (hot_playlist)

| 字段名 | 类型 | 约束 | 描述 |
|-------|------|------|------|
| id | INT | PRIMARY KEY AUTO_INCREMENT | 主键 |
| netease_id | VARCHAR(64) | NOT NULL，UNIQUE | 网易云歌单ID |
| name | VARCHAR(100) | NOT NULL | 歌单名称 |
| cover_url | TEXT | NULL | 封面地址 |
| tags | VARCHAR(200) | NULL | 逗号分隔标签，首个作为分类 |
| creator | VARCHAR(100) | NULL | 创建者 |
| play_count | BIGINT | DEFAULT 0 | 播放量 |
| track_count | INT | DEFAULT 0 | 歌曲数 |
| sort_order | INT | DEFAULT 0 | 排序权重（越小越靠前） |
| status | TINYINT(1) | DEFAULT 1 | 状态（1:显示，0:隐藏） |
| create_time | TIMESTAMP | DEFAULT CURRENT_TIMESTAMP | 创建时间 |

> 老库无需手动建表：后台首次访问「热门歌单」时自动 `CREATE TABLE IF NOT EXISTS`。

### 用户表 (user)

| 字段名 | 类型 | 长度 | 约束 | 描述 | 索引 |
|-------|------|------|------|------|------|
| id | INT | 11 | PRIMARY KEY AUTO_INCREMENT | 用户ID（主键） | 主键索引 |
| username | VARCHAR | 50 | NOT NULL UNIQUE | 用户名（唯一） | 唯一索引 |
| password | VARCHAR | 255 | NOT NULL | 密码（加密存储） | 无 |
| netease_user_id | BIGINT | 20 | NULL | 网易云用户ID | 普通索引 |
| status | TINYINT | 1 | NOT NULL DEFAULT 0 | 用户状态 | 普通索引 |
| deleted | TINYINT | 1 | NOT NULL DEFAULT 0 | 是否删除（1:是，0:否） | 普通索引 |
| is_admin | TINYINT | 1 | NOT NULL DEFAULT 0 | 是否管理员（1:是，0:否） | 普通索引 |
| create_time | TIMESTAMP | - | NOT NULL DEFAULT CURRENT_TIMESTAMP | 创建时间 | 普通索引 |
| update_time | TIMESTAMP | - | NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP | 更新时间 | 无 |

### 播放历史表 (play_history)

> 按歌曲去重存储：同一用户重复播放同一首歌仅更新播放时间（`(user_id, song_id)` 联合唯一）。歌曲名称、封面等信息在查询时通过网易云批量详情接口实时补充并缓存。

| 字段名 | 类型 | 长度 | 约束 | 描述 | 索引 |
|-------|------|------|------|------|------|
| id | INT | 11 | PRIMARY KEY AUTO_INCREMENT | 记录ID（主键） | 主键索引 |
| user_id | INT | 11 | NOT NULL | 用户ID | 联合唯一 / 普通索引 |
| song_id | BIGINT | 20 | NOT NULL | 歌曲ID | 联合唯一 / 普通索引 |
| play_time | DATETIME | - | DEFAULT CURRENT_TIMESTAMP | 播放时间 | (user_id, play_time DESC) 联合索引 |

### 歌单表 (playlist)

| 字段名 | 类型 | 长度 | 约束 | 描述 | 索引 |
|-------|------|------|------|------|------|
| id | INT | 11 | PRIMARY KEY AUTO_INCREMENT | 歌单ID（主键） | 主键索引 |
| user_id | INT | 11 | NOT NULL FOREIGN KEY | 用户ID（外键，关联user.id） | 外键索引 |
| name | VARCHAR | 100 | NOT NULL | 歌单名称 | (user_id, name, deleted) 联合索引 |
| cover_url | LONGTEXT | - | NULL | 封面图片URL | 无 |
| description | TEXT | - | NULL | 描述 | 无 |
| deleted | TINYINT | 1 | NOT NULL DEFAULT 0 | 是否删除（1:是，0:否） | 普通索引 |
| create_time | TIMESTAMP | - | NOT NULL DEFAULT CURRENT_TIMESTAMP | 创建时间 | 无 |
| update_time | TIMESTAMP | - | NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP | 更新时间 | 无 |

### 歌单歌曲表 (playlist_song)

| 字段名 | 类型 | 长度 | 约束 | 描述 | 索引 |
|-------|------|------|------|------|------|
| id | INT | 11 | PRIMARY KEY AUTO_INCREMENT | 记录ID（主键） | 主键索引 |
| playlist_id | INT | 11 | NOT NULL FOREIGN KEY | 歌单ID（外键，关联playlist.id，级联删除） | 外键索引 |
| song_id | BIGINT | 20 | NOT NULL | 歌曲ID | (playlist_id, song_id) 联合唯一 |
| add_time | TIMESTAMP | - | NOT NULL DEFAULT CURRENT_TIMESTAMP | 添加时间 | 普通索引 |

## 🔒 安全特性

### 防护措施
- **IP访问限制**：按作用域分级限流，静态资源豁免，认证接口严格限制防爆破，普通动态接口放宽
- **SQL注入防护**：使用参数化查询和正则检测
- **XSS防护**：输入过滤和输出编码
- **CSRF防护**：全站状态变更接口的CSRF Token校验（Flask-WTF）
- **异常User-Agent检测**：拦截异常访问
- **请求内容检查**：检测恶意请求内容（管理后台接口由登录 + CSRF 保护，不做内容扫描避免误伤）

### 安全配置

在`.env`文件中可以配置以下安全参数：

```bash
# IP访问限制（分级：认证接口严格限制防爆破，普通动态接口放宽）
IP_RATE_LIMIT_ENABLED=True
IP_RATE_LIMIT_AUTH=20
IP_RATE_LIMIT_API=300
IP_RATE_LIMIT_WINDOW=60

# 恶意请求检测
MALICIOUS_REQUEST_DETECTION=True

# IP黑白名单
IP_WHITELIST=127.0.0.1
IP_BLACKLIST=192.168.1.100
```

## 🚀 部署建议

### 生产环境

1. **使用Gunicorn**：代替Flask内置服务器
2. **配置Nginx**：作为反向代理
3. **启用HTTPS**：使用SSL证书
4. **设置防火墙**：限制访问端口
5. **定期备份**：数据库和日志定期备份
6. **修改SECRET_KEY**：`.env`中设置安全的随机值

### 性能优化

1. **数据库索引**：合理设置数据库索引（schema已内置常用索引）
2. **缓存机制**：歌曲详情等外部API结果已内置进程内缓存
3. **异步任务**：使用Celery处理异步任务
4. **静态资源CDN**：使用CDN加速静态资源

## 📚 常见问题

### Q: 无法播放音乐怎么办？
A: 请检查网易云音乐Cookie是否配置正确，或者网络连接是否正常。

### Q: 搜索结果不准确？
A: 请尝试调整搜索关键词，或者检查网易云音乐API是否有更新。

### Q: 系统运行缓慢？
A: 请检查服务器资源使用情况，或者优化数据库查询。


## 📄 许可证

本项目采用MIT许可证 - 查看[LICENSE](LICENSE)文件了解详情

## 🙏 鸣谢

- [Flask](https://flask.palletsprojects.com/) - Python Web框架
- [MySQL](https://www.mysql.com/) - 关系型数据库管理系统

## 🌟 优秀项目推荐

以下是一些与本项目相关的优秀开源项目，供您参考学习：

- 🎵 **[UniMusic](https://github.com/FOxfys/uniapp-music)** - 基于本项目开发的uni-app多平台音乐应用

## 🤝 贡献指南

欢迎提交Issue和Pull Request！

### 贡献步骤

1. **Fork项目**：点击项目页面右上角的Fork按钮
2. **克隆项目**：`git clone https://github.com/itrfcn/Pymusic.git`
3. **创建分支**：`git checkout -b feature/your-feature`
4. **提交更改**：`git commit -am 'Add some feature'`
5. **推送到分支**：`git push origin feature/your-feature`

### 提交Issue

- 描述问题或建议
- 提供复现步骤（如果有）
- 附上相关日志或截图

### 提交Pull Request

- 基于最新的`dev`分支
- 描述变更内容
- 确保代码符合项目规范
- 提交PR后，会进行审核和合并

## 📞 联系方式

如有问题或建议，请通过以下方式联系：

- GitHub: [https://github.com/itrfcn/Pymusic/issues](https://github.com/itrfcn/Pymusic/issues)

---

**注意**：本项目仅供学习和研究使用，请勿用于商业用途。请遵守网易云音乐的相关服务条款。
