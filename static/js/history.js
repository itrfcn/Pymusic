/* 脚本来源：templates/partials/history.html */
// 整体包裹为 IIFE：SPA 每次切页都会重新执行本文件，
// 顶层的 let/const 重复声明会抛错并中断整个脚本（表现为页面一直"加载中"），
// 包进闭包后每次执行都是独立作用域，重复执行安全
(function () {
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
            }, Math.min(index * 12, 400));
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

    // 加载播放历史数据（一次全量加载：记录按歌曲去重，数量有限，无需分页）
    async function loadPlayHistory(page = 1, pageSize = 1000) {
        // 立即尝试获取DOM元素，不使用延迟重试机制
        const loading = document.getElementById('history-loading');
        const noHistory = document.getElementById('no-history');
        const historyList = document.getElementById('history-list');
        const historyBody = document.getElementById('history-body');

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

        // 显示骨架屏
        showSkeleton();

        try {
            // 15 秒超时：外部歌曲详情接口偶发变慢时避免无限转圈
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 15000);
            let response;
            try {
                response = await fetch(`/user/get_history?page=${page}&page_size=${pageSize}`,
                    { signal: controller.signal });
            } finally {
                clearTimeout(timeoutId);
            }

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
                    al: { picUrl: item.cover_url || '/static/img/placeholder.svg' },
                    artists: item.artist ? [{ name: item.artist }] : [{ name: '未知歌手' }],
                    album: { picUrl: item.cover_url || '/static/img/placeholder.svg' }
                }));

                // 无论是否标记了has_details，都使用统一的处理逻辑
                const rows = data.history.map((item, index) => {
                    const rank = index + 1;

                    // 使用缓存的标准化songInfo，确保与main.js兼容
                    const songInfo = currentPageHistoryTracks[index];

                    // 创建列表项
                    const itemElement = document.createElement('div');
                    itemElement.className = 'music-item' + (rank <= 3 ? ' top-rank' : '');
                    itemElement.dataset.songId = item.song_id;

                    // 专辑与时长（时长接口返回毫秒）
                    const albumName = item.album || '未知专辑';
                    const durationText = item.duration
                        ? Math.floor(item.duration / 60000) + ':' + String(Math.floor((item.duration % 60000) / 1000)).padStart(2, '0')
                        : '--:--';

                    itemElement.innerHTML = `
                        <div class="item-content">
                            <div class="item-rank">${rank}</div>
                            <div class="song-cover">
                                <img src="${window.escapeHtml(songInfo.al.picUrl)}" alt="${window.escapeHtml(songInfo.name)}"
                                     loading="lazy" onerror="this.src='/static/img/placeholder.svg'">
                                <div class="cover-play"><i class="fa-solid fa-play"></i></div>
                            </div>
                            <div class="song-details">
                                <div class="song-name">${window.escapeHtml(songInfo.name)}</div>
                                <div class="song-artist">${window.escapeHtml(songInfo.ar[0].name)}</div>
                            </div>
                            <div class="song-album" title="${window.escapeHtml(albumName)}">${window.escapeHtml(albumName)}</div>
                            <div class="song-duration">${durationText}</div>
                            <div class="play-time">${formatTime(item.play_time)}</div>
                            <button type="button" class="btn-del-history" data-song-id="${item.song_id}" title="从播放历史中删除">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                    `;

                    // 添加删除单条事件
                    const delBtn = itemElement.querySelector('.btn-del-history');
                    if (delBtn) {
                        delBtn.addEventListener('click', function (e) {
                            e.stopPropagation();
                            deleteHistoryItem(item.song_id, itemElement);
                        });
                    }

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

                // 更新页头统计信息
                const totalEl = document.getElementById('history-total');
                if (totalEl) totalEl.textContent = data.total;
                const statsEl = document.getElementById('history-stats');
                if (statsEl) statsEl.style.display = 'flex';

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

                    const noHistory = document.getElementById('no-history');
                    if (noHistory) {
                        if (error.message && (error.message.includes('登录') || error.message.includes('需要'))) {
                            noHistory.innerHTML = `
                                <p>请先登录后查看播放历史</p>
                                <a href="/login" class="btn-primary">去登录</a>
                            `;
                        } else {
                            // 加载失败（超时/网络/服务错误）：给出明确提示和重试入口，避免页面一直空白转圈
                            noHistory.innerHTML = `
                                <p>加载播放历史失败，请稍后重试</p>
                                <button type="button" class="btn-primary" id="history-retry">重新加载</button>
                            `;
                        }
                        noHistory.style.display = 'block';
                        const retryBtn = document.getElementById('history-retry');
                        if (retryBtn) {
                            retryBtn.addEventListener('click', function() {
                                noHistory.style.display = 'none';
                                loadPlayHistory();
                            });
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

    // 删除单条播放历史
    async function deleteHistoryItem(songId, itemElement) {
        try {
            const resp = await fetch(`/user/history/${encodeURIComponent(songId)}`, { method: 'DELETE' });
            if (resp.redirected || resp.url.includes('/login')) {
                window.location.href = '/login';
                return;
            }
            if (!resp.ok) throw new Error(`删除失败: ${resp.status}`);

            // 带过渡动画移除该行
            if (itemElement) {
                itemElement.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
                itemElement.style.opacity = '0';
                itemElement.style.transform = 'translateX(20px)';
                setTimeout(() => itemElement.remove(), 250);
            }

            // 更新统计数字
            const totalEl = document.getElementById('history-total');
            if (totalEl) totalEl.textContent = Math.max(0, parseInt(totalEl.textContent, 10) - 1);

            // 全部删完后回到空状态
            setTimeout(() => {
                if (!document.querySelector('#history-body .music-item')) {
                    document.getElementById('history-list').style.display = 'none';
                    document.getElementById('history-stats').style.display = 'none';
                    document.getElementById('no-history').style.display = 'block';
                }
            }, 300);
        } catch (error) {
            console.error('删除播放历史失败:', error);
            showToast('删除失败，请稍后重试', 'error');
        }
    }

    // 自定义确认弹窗（复用全局 modal-overlay 样式，替代浏览器原生 confirm）
    function showConfirmDialog(title, message, confirmText, onConfirm) {
        // 同一时刻只保留一个确认弹窗
        const old = document.getElementById('confirm-dialog-overlay');
        if (old) old.remove();

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.id = 'confirm-dialog-overlay';
        overlay.innerHTML = `
            <div class="modal-content">
                <div class="modal-header">
                    <h3>${window.escapeHtml(title)}</h3>
                    <button type="button" class="modal-close-btn" data-act="cancel">
                        <i class="fa-solid fa-times"></i>
                    </button>
                </div>
                <div class="modal-body">
                    <p style="margin:0; color: var(--color-text-secondary);">${window.escapeHtml(message)}</p>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-cancel" data-act="cancel">取消</button>
                    <button type="button" class="btn btn-danger" data-act="ok">${window.escapeHtml(confirmText)}</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        overlay.style.display = 'flex';
        document.body.style.overflow = 'hidden';

        const close = () => {
            overlay.remove();
            document.body.style.overflow = '';
        };

        overlay.addEventListener('click', function (e) {
            const act = e.target.closest('[data-act]');
            if (act) {
                const ok = act.dataset.act === 'ok';
                close();
                if (ok) onConfirm();
            } else if (e.target === overlay) {
                close();
            }
        });
    }

    // 清空全部播放历史
    async function clearAllHistory() {
        showConfirmDialog('清空播放历史', '确定要清空全部播放历史吗？此操作不可恢复。', '清空', async () => {
            try {
                const resp = await fetch('/user/history', { method: 'DELETE' });
                if (resp.redirected || resp.url.includes('/login')) {
                    window.location.href = '/login';
                    return;
                }
                if (!resp.ok) throw new Error(`清空失败: ${resp.status}`);

                document.getElementById('history-list').style.display = 'none';
                document.getElementById('history-stats').style.display = 'none';
                document.getElementById('no-history').style.display = 'block';
            } catch (error) {
                console.error('清空播放历史失败:', error);
                showToast('清空失败，请稍后重试', 'error');
            }
        });
    }

    // 绑定清空按钮（SPA 每次切页重新执行，clone 解绑旧监听避免重复绑定）
    const clearBtn = document.getElementById('clear-history-btn');
    if (clearBtn) {
        const fresh = clearBtn.cloneNode(true);
        clearBtn.parentNode.replaceChild(fresh, clearBtn);
        fresh.addEventListener('click', clearAllHistory);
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
        al: songInfo.al || songInfo.album || { picUrl: songInfo.pic || songInfo.picUrl || '/static/img/placeholder.svg' },
        artists: songInfo.ar || songInfo.artists || [{ name: songInfo.ar_name || songInfo.artist || '未知歌手' }],
        album: songInfo.al || songInfo.album || { picUrl: songInfo.pic || songInfo.picUrl || '/static/img/placeholder.svg' }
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

    // 脚本自身与 SPA 切页都可能触发初始化，500ms 内去重避免重复请求/重复渲染
    let lastHistoryInitAt = 0;
    function initHistoryOnce() {
        const now = Date.now();
        if (now - lastHistoryInitAt < 500) return;
        lastHistoryInitAt = now;
        loadPlayHistory();
    }

    setTimeout(initHistoryOnce, 100);

    // 支持手动刷新播放历史数据
    window.refreshPlayHistory = function() {
        loadPlayHistory();
    };

    // main.js 切到历史页时会尝试调用 window.initHistoryPage
    window.initHistoryPage = initHistoryOnce;

    // 初始化加载时间
    window.lastLoadTime = 0;
})();
