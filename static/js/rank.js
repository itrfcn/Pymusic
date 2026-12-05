/* 脚本来源：templates/partials/rank.html */
function initRankPage() {
    // 音乐排行榜主程序
    // 功能：展示不同类型的音乐排行榜，支持点击直接播放歌曲

    // 排行榜类型与播放列表ID的映射
    const playlistMap = {
        popular: '3778678' ,   // 热歌榜
        hot: '19723756',      // 飙升榜
        new: '3779629',       // 新歌榜
        original: '2884035'  // 原创榜
    };

    // 存储从API获取的排行榜数据
    const rankingData = {};

    // 当前激活的排行榜类型
    let activeType = 'popular';

    // ====== 数据获取 ======

    /**
     * 从API获取排行榜数据（带重试逻辑）
     * @param {string} type - 排行榜类型
     * @param {number} retryCount - 当前重试次数
     * @param {number} maxRetries - 最大重试次数
     * @returns {Promise<Array>} 歌曲列表数据
     */
    async function fetchPlaylistData(type, retryCount = 0, maxRetries = 3) {
        try {
            // 获取对应类型的播放列表ID
            const playlistId = playlistMap[type];
            if (!playlistId) {
                throw new Error('未找到对应的播放列表ID');
            }

            // 优先使用缓存数据
            if (rankingData[playlistId] && rankingData[playlistId].length > 0) {
                return rankingData[playlistId];
            }

            // 请求API获取数据
            const response = await fetch(`/music/playlist/${playlistId}`);
            if (!response.ok) {
                throw new Error(`API请求失败: ${response.status}`);
            }

            const data = await response.json();

            // 转换数据格式以适应渲染需求，只使用接口返回的实际数据
            const songs = data.result && data.result.tracks ? 
                data.result.tracks.map((song, index) => ({
                    id: song.id,
                    name: song.name || '未知歌曲',
                    artist: song.artists ? song.artists.map(ar => ar.name).join(', ') : '未知歌手',
                    album: song.album ? song.album.name : '未知专辑',
                    cover: song.album ? song.album.picUrl : '',
                })) : [];

            // 数据为空时进行重试
            if (songs.length === 0 && retryCount < maxRetries) {
                await new Promise(resolve => setTimeout(resolve, 1000));
                return fetchPlaylistData(type, retryCount + 1, maxRetries);
            }

            // 缓存数据
            rankingData[playlistId] = songs;

            return songs;
        } catch (error) {
            console.error('获取排行榜数据失败:', error);
            // 请求出错时进行重试
            if (retryCount < maxRetries) {
                await new Promise(resolve => setTimeout(resolve, 1000));
                return fetchPlaylistData(type, retryCount + 1, maxRetries);
            }
            return [];
        }
    }

    // ====== 视图渲染 ======

    // 检查页面是否包含排行榜内容容器，避免在其他页面执行时出错
    const contentContainer = document.querySelector('.ranking-content');

    // 如果不在排行榜页面，不执行后续代码
    if (!contentContainer) {
        console.log('不在排行榜页面，跳过排行榜初始化');
        return;
    }

    /**
     * 显示加载状态
     */
    function showLoading() {
        contentContainer.innerHTML = `
        <div class="loading">
            加载排行榜数据中
            <div class="spinner"></div>
        </div>
    `;
    }

    /**
     * 渲染排行榜列表
     * @param {string} type - 排行榜类型
     */
    function renderRanking(type) {
        const songs = rankingData[type];
        if (!songs || songs.length === 0) {
            contentContainer.innerHTML = `
                <div class="loading">
                    暂无数据
                </div>
            `;
            return;
        }

        contentContainer.innerHTML = '<div class="ranking-list"></div>';
        const listContainer = contentContainer.querySelector('.ranking-list');

        // 遍历渲染每首歌曲
        songs.forEach((song, index) => {
            const rank = index + 1;

            // 创建歌曲项元素
            const item = document.createElement('div');
            item.className = 'ranking-item';
            item.dataset.id = song.id;
            item.dataset.type = type;

            // 渲染歌曲项HTML
            item.innerHTML = `
            <div class="rank-number ${rank <= 3 ? 'top-' + rank : ''}">${rank}</div>
            <div class="rank-song-info">
                <img src="${window.escapeHtml(song.cover || '/static/img/placeholder.svg')}" alt="${window.escapeHtml(song.name)}" class="song-cover" loading="lazy" decoding="async">
                <div class="rank-song-details">
                    <div class="rank-song-name">${window.escapeHtml(song.name)}</div>
                    <div class="rank-song-artist">${window.escapeHtml(song.artist)}</div>
                    ${song.album ? `<div class="rank-song-album">${window.escapeHtml(song.album)}</div>` : ''}
                </div>
            </div>
        `;

            // 绑定歌曲点击事件 - 直接播放
            item.addEventListener('click', () => {
                // 准备当前排行榜的歌曲列表
                const currentSongsList = rankingData[type].map(song => ({
                    id: song.id,
                    name: song.name,
                    artists: song.artist ? [{ name: song.artist }] : [],
                    album: { picUrl: song.cover },
                    dt: song.duration || 0
                }));

                // 调用全局播放器功能播放当前歌曲
                if (window.playTrackFromPlaylist) {
                    window.playTrackFromPlaylist(currentSongsList, index);
                } else {
                    // 简单的视觉反馈
                    showPlayingIndicator(item);
                }
            });

            listContainer.appendChild(item);
        });

        // 隐藏加载更多按钮
        document.getElementById('load-more').style.display = 'none';
    }

    /**
     * 显示播放指示器（备用方案）
     * @param {HTMLElement} element - 要添加指示器的元素
     */
    function showPlayingIndicator(element) {
        const playIndicator = document.createElement('div');
        playIndicator.className = 'playing-indicator';
        playIndicator.textContent = '▶';
        element.appendChild(playIndicator);

        setTimeout(() => {
            playIndicator.remove();
        }, 1000);
    }

    /**
     * 加载并渲染指定类型的排行榜
     * @param {string} type - 排行榜类型
     */
    async function loadAndRenderRanking(type) {
        showLoading();

        try {
            // 使用缓存或获取新数据
            if (!rankingData[type]) {
                rankingData[type] = await fetchPlaylistData(type);
            }

            // 延迟显示避免闪烁
            setTimeout(() => {
                renderRanking(type);
            }, 300);
        } catch (error) {
            console.error('加载排行榜失败:', error);
            contentContainer.innerHTML = `
                <div class="loading">
                    加载失败，请稍后重试
                </div>
            `;
        }
    }

    // ====== 事件处理 ======

    // 初始化：加载默认排行榜
    if (contentContainer) {
        loadAndRenderRanking(activeType);
    }

    // 排行榜类型切换处理
    const tabs = document.querySelectorAll('.tab');
    tabs.forEach(tab => {
        tab.addEventListener('click', function () {
            const type = this.dataset.type;
            if (type === activeType) return;

            // 更新激活状态
            tabs.forEach(t => t.classList.remove('active'));
            this.classList.add('active');
            activeType = type;

            // 加载并渲染新的排行榜
            loadAndRenderRanking(type);
        });
    });

    // ====== 样式补充 ======

    // 添加播放指示器样式
    const style = document.createElement('style');
    style.textContent = `
        .playing-indicator {
            position: absolute;
            top: 50%;
            right: 20px;
            transform: translateY(-50%);
            background: rgba(230, 46, 4, 0.9);
            color: white;
            border-radius: 50%;
            width: 30px;
            height: 30px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 16px;
            animation: pulse 1s ease-in-out;
        }

        @keyframes pulse {
            0% { transform: translateY(-50%) scale(0.8); opacity: 0; }
            50% { transform: translateY(-50%) scale(1.1); opacity: 1; }
            100% { transform: translateY(-50%) scale(1); opacity: 1; }
        }
    `;
    document.head.appendChild(style);
}

// 兼容 SPA 动态注入：脚本被 fetch 注入时 DOMContentLoaded 已经触发过，需要立即执行
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initRankPage);
} else {
    initRankPage();
}
