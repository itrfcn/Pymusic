-- 首页轮播图表（管理员自定义，展示在发现页顶部）
CREATE TABLE IF NOT EXISTS home_banner (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    title       VARCHAR(100) NOT NULL,
    description TEXT,
    image_url   TEXT NOT NULL,
    link_url    VARCHAR(255),
    sort_order  INT DEFAULT 0,
    status      TINYINT(1) DEFAULT 1,
    create_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 默认轮播图（原写死的 3 张，可在后台「系统设置 → 首页轮播图」修改）
INSERT INTO home_banner (title, description, image_url, link_url, sort_order, status) VALUES
('夏日音乐盛宴', '精选夏日热门单曲，陪你度过炎炎夏日', 'https://picsum.photos/id/1035/1200/400', '', 0, 1),
('经典摇滚回顾', '那些影响一代人的摇滚传奇', 'https://picsum.photos/id/1072/1200/400', '', 10, 1),
('治愈系民谣', '用温柔旋律抚平你的疲惫', 'https://picsum.photos/id/1082/1200/400', '', 20, 1);

-- 首页推荐歌单表（管理员自定义，展示在发现页「编辑推荐」区）
CREATE TABLE IF NOT EXISTS home_playlist (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    cover_url   TEXT,
    description TEXT,
    netease_id  VARCHAR(64) NOT NULL COMMENT '网易云歌单ID',
    sort_order  INT DEFAULT 0,
    status      TINYINT(1) DEFAULT 1,
    create_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 热门歌单本地配置表（管理员维护，用于「发现音乐」页热门歌单区）
-- 来源开关：system_config.HOT_PLAYLIST_SOURCE = upstream | manual
CREATE TABLE IF NOT EXISTS hot_playlist (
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
);

-- 系统设置表（后台可配置项，覆盖环境变量默认值）
CREATE TABLE IF NOT EXISTS system_config (
    config_key   VARCHAR(64)  NOT NULL PRIMARY KEY,
    config_value TEXT         NOT NULL,
    updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP NULL ON UPDATE CURRENT_TIMESTAMP
);

-- 用户表
CREATE TABLE user (
    id              INT AUTO_INCREMENT
        PRIMARY KEY,
    username        VARCHAR(50)                         NOT NULL,
    password        VARCHAR(255)                        NOT NULL,
    netease_user_id BIGINT                              NULL,
    status          TINYINT(1) DEFAULT 0                NOT NULL,
    deleted         TINYINT(1) DEFAULT 0                NOT NULL,
    is_admin        TINYINT(1) DEFAULT 0                NOT NULL,
    create_time     TIMESTAMP DEFAULT CURRENT_TIMESTAMP NULL,
    update_time     TIMESTAMP DEFAULT CURRENT_TIMESTAMP NULL ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT username
        UNIQUE (username)
);

-- 播放历史表
CREATE TABLE play_history (
    id        INT AUTO_INCREMENT
        PRIMARY KEY,
    user_id   INT                                NOT NULL,
    song_id   BIGINT                             NOT NULL,
    play_time DATETIME DEFAULT CURRENT_TIMESTAMP NULL,
    CONSTRAINT idx_user_song
        UNIQUE (user_id, song_id)
);

CREATE INDEX idx_song_id
    ON play_history (song_id);

CREATE INDEX idx_user_id
    ON play_history (user_id);

CREATE INDEX idx_user_time
    ON play_history (user_id ASC, play_time DESC);

-- 歌单表
CREATE TABLE playlist (
    id          INT AUTO_INCREMENT
        PRIMARY KEY,
    user_id     INT                                 NOT NULL,
    name        VARCHAR(100)                        NOT NULL,
    cover_url   LONGTEXT                            NULL,
    description TEXT                                NULL,
    deleted     TINYINT(1) DEFAULT 0                NOT NULL,
    create_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP NULL,
    update_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP NULL ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_user_name_deleted (user_id, name, deleted),
    CONSTRAINT playlist_ibfk_1
        FOREIGN KEY (user_id) REFERENCES user (id)
);

CREATE INDEX idx_playlist_user_id
    ON playlist (user_id);

-- 歌单歌曲表
CREATE TABLE playlist_song (
    id          INT AUTO_INCREMENT
        PRIMARY KEY,
    playlist_id INT                                 NOT NULL,
    song_id     BIGINT                              NOT NULL,
    add_time    TIMESTAMP DEFAULT CURRENT_TIMESTAMP NULL,
    CONSTRAINT unique_playlist_song
        UNIQUE (playlist_id, song_id),
    CONSTRAINT playlist_song_ibfk_1
        FOREIGN KEY (playlist_id) REFERENCES playlist (id)
            ON DELETE CASCADE
);

CREATE INDEX idx_playlist_song_playlist_id
    ON playlist_song (playlist_id);

CREATE INDEX idx_playlist_song_song_id
    ON playlist_song (song_id);