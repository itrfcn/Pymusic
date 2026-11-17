/* 脚本来源：templates/partials/history.html */
    // 列表项淡入动画
    function animateListItems() {
        const items = document.querySelectorAll('#history-body .music-item:not(.error-item)');
        items.forEach((item, index) => {
            item.style.opacity = '0';
            item.style.transform = 'translateY(10px)';
            setTimeout(() => {
                item.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
                item.style.opacity = '1';
                item.style.transform = 'translateY(0)';
            }, index * 50);
        });
    }

    // 初始化骨架屏容器
    function initSkeletonContainer() {
        // 尝试从DOM中查找现有容器
        let container = document.querySelector('.skeleton-container');

        // 如果找不到，创建新的
        if (!container) {
            container = document.createElement('div');
            container.className = 'skeleton-container';
            container.style.display = 'none';

            // 查找并添加到正确的容器
            const historyContent = document.querySelector('.history-content');
            if (historyContent) {
                // 确保添加到正确位置，在loading、no-history和history-list之前
                const loading = document.getElementById('history-loading');
                if (loading && loading.parentNode === historyContent) {
                    historyContent.insertBefore(container, loading);
                } else {
                    historyContent.appendChild(container);
                }
            }
        }

        // 更新全局引用
        window.skeletonContainer = container;
        return container;
    }


    // 显示骨架屏
    function showSkeleton() {
        // 确保骨架屏容器存在
        let container = window.skeletonContainer;
        if (!container || !container.parentNode) {
            container = initSkeletonContainer();
        }

        if (container) {
            // 清空现有内容
            container.innerHTML = '';

            // 确保容器在DOM中
            if (!container.parentNode) {
                const historyContent = document.querySelector('.history-content');
                if (historyContent) {
                    const loading = document.getElementById('history-loading');
                    if (loading && loading.parentNode === historyContent) {
                        historyContent.insertBefore(container, loading);
                    } else {
                        historyContent.appendChild(container);
                    }
                }
            }

            // 创建10个骨架屏项
            for (let i = 0; i < 10; i++) {
                const skeletonItem = document.createElement('div');
                skeletonItem.className = 'skeleton-item';
                skeletonItem.innerHTML = `
                    <div class="skeleton-cover"></div>
                    <div class="skeleton-content">
                        <div class="skeleton-title"></div>
                        <div class="skeleton-subtitle"></div>
                    </div>
                    <div class="skeleton-time"></div>
                `;
                container.appendChild(skeletonItem);
            }

            // 显示骨架屏
            container.style.display = 'block';
        }
    }

    // 隐藏骨架屏
    function hideSkeleton() {
        if (window.skeletonContainer) {
            window.skeletonContainer.style.display = 'none';
        }
    }

    // 当前历史页的标准 track 列表（供点击播放时作为完整播放列表）
    let currentPageHistoryTracks = [];

    // 加载播放历史数据
    async function loadPlayHistory(page = 1, pageSize = 10) {
        // 立即尝试获取DOM元素，不使用延迟重试机制
        const loading = document.getElementById('history-loading');
        const noHistory = document.getElementById('no-history');
        const historyList = document.getElementById('history-list');
        const historyBody = document.getElementById('history-body');
        const pagination = document.getElementById('pagination');

        // 元素不存在时直接返回，避免后续代码报错
        if (!loading || !noHistory || !historyList || !historyBody) return;

        // 尝试设置加载状态（如果元素存在）
        if (loading) loading.style.display = 'none'; // 隐藏文字提示，只使用骨架屏
        if (noHistory) noHistory.style.display = 'none';
        if (historyList) historyList.style.display = 'none';

        // 确保骨架屏容器在DOM中（特别是在页面切换后）
        initSkeletonContainer();

        // 隐藏任何可能存在的错误容器
        const errorContainer = document.querySelector('.error-container');
        if (errorContainer) {
            errorContainer.style.display = 'none';
        }

        // 清空历史记录内容（如果元素存在）
        if (historyBody) historyBody.innerHTML = '';
        if (pagination) pagination.innerHTML = '';

        // 显示骨架屏
        showSkeleton();

        try {
            const response = await fetch(`/user/get_history?page=${page}&page_size=${pageSize}`);

            // 检查是否被重定向到登录页面
            if (response.redirected || response.url.includes('/login')) {

                window.location.href = '/login';
                return;
            }

            // 检查响应是否成功
            if (!response.ok) {
                throw new Error(`API请求失败: ${response.status}`);
            }

            // 解析JSON响应数据
            const data = await response.json();

            if (data.history && data.history.length > 0) {
                // 清空现有内容
                historyBody.innerHTML = '';

                // 先把当前页歌曲标准化并缓存：点击播放时作为完整播放列表
                currentPageHistoryTracks = data.history.map(item => ({
                    id: item.song_id,
                    name: item.name || `歌曲ID: ${item.song_id}`,
                    ar: item.artist ? [{ name: item.artist }] : [{ name: '未知歌手' }],
                    al: { picUrl: item.cover_url || '/static/img/logo.png' },
                    artists: item.artist ? [{ name: item.artist }] : [{ name: '未知歌手' }],
                    album: { picUrl: item.cover_url || '/static/img/logo.png' }
                }));

                // 无论是否标记了has_details，都使用统一的处理逻辑
                const rows = data.history.map((item, index) => {
                    const rank = (page - 1) * pageSize + index + 1;

                    // 使用缓存的标准化songInfo，确保与main.js兼容
                    const songInfo = currentPageHistoryTracks[index];

                    // 创建列表项
                    const itemElement = document.createElement('div');
                    itemElement.className = 'music-item';
                    itemElement.dataset.songId = item.song_id;

                    itemElement.innerHTML = `
                        <div class="item-content">
                            <div class="item-rank">${rank}</div>
                            <div class="item-info">
                                <div class="song-cover">
                                    <img src="${songInfo.al.picUrl}" alt="${window.escapeHtml(songInfo.name)}">
                                </div>
                                <div class="song-details">
                                    <div class="song-name">${window.escapeHtml(songInfo.name)}</div>
                                    <div class="song-artist">${window.escapeHtml(songInfo.ar[0].name)}</div>
                                </div>
                            </div>
                        </div>
                        <div class="play-time">${formatTime(item.play_time)}</div>
                    `;

                    // 添加点击事件
                    itemElement.addEventListener('click', function(e) {
                        if (!e.target.closest('.btn-play') && !e.target.closest('.btn-add')) {
                            playSongWithInfo(songInfo);
                        }
                    });

                    return itemElement;
                });

                // 添加到容器
                rows.forEach(row => {
                    historyBody.appendChild(row);
                });
                // 生成分页控件

                // 生成分页控件
                generatePagination(page, data.total_pages);

                // 显示历史记录列表
                historyList.style.display = 'block';

                // 添加列表项动画
                setTimeout(animateListItems, 100);
            } else {
                // 显示无历史记录
                noHistory.style.display = 'block';
            }
        } catch (error) {
                    hideSkeleton();

                    // 简化错误处理，直接使用现有UI元素
                    if (error.message && (error.message.includes('登录') || error.message.includes('需要'))) {
                        // 如果是登录相关错误，显示提示信息
                        const noHistory = document.getElementById('no-history');
                        if (noHistory) {
                            noHistory.innerHTML = `
                                <p>请先登录后查看播放历史</p>
                                <a href="/login" class="btn-primary">去登录</a>
                            `;
                            noHistory.style.display = 'block';
                        }
                    }
                    console.error('加载播放历史失败:', error);
                } finally {
                        // 隐藏骨架屏
                    hideSkeleton();

                    // 确保loading元素存在 (已设置为默认隐藏，但保留以备将来需要)
                    if (loading) {
                        loading.style.display = 'none';
                    }
                }
    }

    // 格式化时间
    function formatTime(timeStr) {
        const date = new Date(timeStr);
        const now = new Date();
        const diff = now - date;

        // 小于1分钟
        if (diff < 60 * 1000) {
            return '刚刚';
        }

        // 小于1小时
        if (diff < 60 * 60 * 1000) {
            return Math.floor(diff / (60 * 1000)) + '分钟前';
        }

        // 小于24小时
        if (diff < 24 * 60 * 60 * 1000) {
            return Math.floor(diff / (60 * 60 * 1000)) + '小时前';
        }

        // 小于7天
        if (diff < 7 * 24 * 60 * 60 * 1000) {
            return Math.floor(diff / (24 * 60 * 60 * 1000)) + '天前';
        }

        // 超过7天显示具体日期
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');

        if (year === now.getFullYear()) {
            return `${month}-${day}`;
        }

        return `${year}-${month}-${day}`;
    }

    // 生成分页控件
    function generatePagination(currentPage, totalPages) {
        const pagination = document.getElementById('pagination');
        pagination.innerHTML = '';

        // 上一页按钮
        const prevBtn = document.createElement('button');
        prevBtn.className = 'page-btn';
        prevBtn.textContent = '上一页';
        prevBtn.disabled = currentPage === 1;
        prevBtn.addEventListener('click', function() {
            if (currentPage > 1) {
                loadPlayHistory(currentPage - 1);
            }
        });
        pagination.appendChild(prevBtn);

        // 页码按钮
        let startPage = Math.max(1, currentPage - 2);
        let endPage = Math.min(totalPages, startPage + 4);

        if (endPage - startPage < 4) {
            startPage = Math.max(1, endPage - 4);
        }

        for (let i = startPage; i <= endPage; i++) {
            const pageBtn = document.createElement('button');
            pageBtn.className = `page-btn ${i === currentPage ? 'active' : ''}`;
            pageBtn.textContent = i;
            pageBtn.addEventListener('click', function() {
                loadPlayHistory(i);
            });
            pagination.appendChild(pageBtn);
        }

        // 下一页按钮
        const nextBtn = document.createElement('button');
        nextBtn.className = 'page-btn';
        nextBtn.textContent = '下一页';
        nextBtn.disabled = currentPage === totalPages;
        nextBtn.addEventListener('click', function() {
            if (currentPage < totalPages) {
                loadPlayHistory(currentPage + 1);
            }
        });
        pagination.appendChild(nextBtn);
    }

    // 带歌曲信息的播放函数
    function playSongWithInfo(songInfo) {
    // 验证songInfo对象是否存在
    if (!songInfo || typeof songInfo !== 'object') {
        return;
    }

    // 尝试从多个可能的字段获取歌曲ID
    let songId = songInfo.id || songInfo.song_id || songInfo.songid;

    // 强制转换为字符串并验证
    if (songId !== undefined && songId !== null) {
        songId = String(songId).trim();

        // 验证歌曲ID是否为有效的数字格式
        if (!/^\d+$/.test(songId)) {
            return;
        }
    } else {
        return;
    }

    // 创建标准化的track对象，确保与main.js兼容
    const track = {
        id: songId,
        name: songInfo.name || `歌曲ID: ${songId}`,
        ar: songInfo.ar || songInfo.artists || [{ name: songInfo.ar_name || songInfo.artist || '未知歌手' }],
        al: songInfo.al || songInfo.album || { picUrl: songInfo.pic || songInfo.picUrl || '/static/img/logo.png' },
        artists: songInfo.ar || songInfo.artists || [{ name: songInfo.ar_name || songInfo.artist || '未知歌手' }],
        album: songInfo.al || songInfo.album || { picUrl: songInfo.pic || songInfo.picUrl || '/static/img/logo.png' }
    };

    // 使用标准的播放接口：把当前历史页歌曲作为完整播放列表，
    // 播放点击的那首（保证播放列表/自动连播正常），找不到时才退回单曲
    if (typeof window.playTrackFromPlaylist === 'function') {
        const idx = currentPageHistoryTracks.findIndex(t => String(t.id) === String(songId));
        if (idx >= 0) {
            window.playTrackFromPlaylist(currentPageHistoryTracks, idx);
        } else {
            window.playTrackFromPlaylist([track], 0);
        }
    } else if (typeof window.playTrack === 'function') {
        window.playTrack(0);
    }
}

    // 页面加载时立即初始化，使用setTimeout确保DOM完全准备就绪
    setTimeout(() => {
        loadPlayHistory();
    }, 100);

    // 支持手动刷新播放历史数据
    window.refreshPlayHistory = function() {
        loadPlayHistory();
    };

    // 初始化加载时间
    window.lastLoadTime = 0;
