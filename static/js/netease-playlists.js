/* 脚本来源：templates/partials/netease_playlists.html */
// 页面加载完成后执行
function initNeteasePlaylistsPage() {
    // 获取当前用户信息
    fetch('/user/get_user_info')
        .then(response => response.json())
        .then(data => {
            if (data.data && data.data.netease_user_id) {
                document.getElementById('neteaseUserId').value = data.data.netease_user_id;
                // 如果已设置ID，自动加载歌单
                loadNeteasePlaylists(data.data.netease_user_id);
            }
        })
        .catch(error => {
            showToast('获取用户信息失败', 'error');
        });

    // 保存网易云ID按钮点击事件
    document.getElementById('saveNeteaseIdBtn').addEventListener('click', function() {
        const neteaseUserId = document.getElementById('neteaseUserId').value.trim();
        const messageDiv = document.getElementById('settingsMessage');
        const saveBtn = this;

        if (!neteaseUserId) {
            messageDiv.textContent = '请输入网易云用户ID';
            messageDiv.className = 'message error';
            return;
        }

        // 验证ID格式
        if (!/^\d+$/.test(neteaseUserId)) {
            messageDiv.textContent = '网易云用户ID必须是数字';
            messageDiv.className = 'message error';
            return;
        }

        // 禁用按钮，防止重复点击
        saveBtn.disabled = true;
        saveBtn.textContent = '保存中...';

        // 创建一个Promise，确保按钮至少禁用1秒
        const minDelayPromise = new Promise(resolve => {
            setTimeout(resolve, 1000);
        });

        // 调用API更新网易云ID
        const apiPromise = fetch('/user/update_netease_user_id', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ new_netease_user_id: neteaseUserId })
        })
        .then(response => response.json())
        .then(data => {
            if (data.message === '修改网易云用户ID成功') {
                messageDiv.textContent = '保存成功！';
                messageDiv.className = 'message success';
                // 保存成功后加载歌单
                loadNeteasePlaylists(neteaseUserId);
            } else {
                messageDiv.textContent = data.message || '保存失败';
                messageDiv.className = 'message error';
            }
        })
        .catch(error => {
            showToast('更新网易云ID失败', 'error');
            messageDiv.textContent = '网络错误，请稍后重试';
            messageDiv.className = 'message error';
        });

        // 等待API请求和最小延迟都完成后，才重新启用按钮
        Promise.all([apiPromise, minDelayPromise])
        .finally(() => {
            // 无论成功或失败，都重新启用按钮
            saveBtn.disabled = false;
            saveBtn.textContent = '保存';
        });
    });

    // 刷新歌单按钮点击事件 - 节流实现，每秒只能点击一次
    let lastRefreshClickTime = 0;
    document.getElementById('refreshPlaylistsBtn').addEventListener('click', function() {
        const currentTime = Date.now();
        if (currentTime - lastRefreshClickTime < 1000) {
            return; // 1秒内只能点击一次
        }
        lastRefreshClickTime = currentTime;

        const neteaseUserId = document.getElementById('neteaseUserId').value.trim();
        if (neteaseUserId) {
            loadNeteasePlaylists(neteaseUserId);
        } else {
            showToast('请先设置网易云用户ID', 'warning');
        }
    });

    // 数据管理对象
    const dataStore = {
        allPlaylists: [],      // 所有歌单数据
        currentPlaylist: null, // 当前显示的歌单
    };

    // DOM元素缓存
    const modalElements = {
        modal: document.getElementById('playlist-modal'),
        closeModal: document.querySelector('.close-modal'),
        modalTitle: document.getElementById('modal-title'),
        detailCover: document.getElementById('detail-cover'),
        detailName: document.getElementById('detail-name'),
        detailCreator: document.getElementById('detail-creator'),
        detailPlaycount: document.getElementById('detail-playcount'),
        detailSongcount: document.getElementById('detail-songcount'),
        songList: document.getElementById('song-list')
    };

    // 加载网易云歌单函数
    let isLoadingPlaylists = false; // 防重复执行标志
    function loadNeteasePlaylists(neteaseUserId) {
        if (isLoadingPlaylists) {
            return; // 如果正在加载，直接返回
        }

        isLoadingPlaylists = true; // 设置加载状态为true
        const playlistsContainer = document.getElementById('playlistsList');
        playlistsContainer.innerHTML = '<div class="loading">加载中...</div>';

        // 调用音乐API获取网易云歌单
        fetch(`/music/userlist/${neteaseUserId}`)
            .then(response => response.json())
            .then(data => {
                if (data.code === 200) {
                    // 清空容器
                    playlistsContainer.innerHTML = '';

                    // 处理歌单数据
                    dataStore.allPlaylists = data.playlist.map(playlist => ({
                        id: playlist.id,
                        name: playlist.name,
                        cover: playlist.coverImgUrl || `https://picsum.photos/300/300?random=${playlist.id}`,
                        playCount: playlist.playCount || 0,
                        creator: playlist.creator ? playlist.creator.nickname : '未知创作者',
                        tags: playlist.tags || [],
                        songCount: playlist.trackCount || 0,
                        songs: []
                    }));

                    // 遍历歌单并创建元素
                    data.playlist.forEach(playlist => {
                        const playlistItem = document.createElement('div');
                        playlistItem.className = 'playlist-item';
                        playlistItem.dataset.id = playlist.id;

                        playlistItem.innerHTML = `
                            <div class="playlist-cover">
                                <img src="${playlist.coverImgUrl || 'https://picsum.photos/150/150?random=1'}" alt="${window.escapeHtml(playlist.name)}">
                            </div>
                            <div class="playlist-info">
                                <h3 class="playlist-name">${window.escapeHtml(playlist.name)}</h3>
                                <p class="playlist-description">${playlist.description || '暂无描述'}</p>
                                <div class="playlist-meta">
                                    <span><i class="fa-solid fa-music"></i> ${playlist.trackCount} 首歌曲</span>
                                    <span><i class="fa-solid fa-eye"></i> ${playlist.playCount || 0} 次播放</span>
                                </div>
                            </div>
                        `;

                        // 添加点击事件
                        playlistItem.addEventListener('click', () => {
                            showPlaylistDetail(playlist.id);
                        });

                        playlistsContainer.appendChild(playlistItem);
                    });
                } else {
                    playlistsContainer.innerHTML = '<div class="error-message">' + window.escapeHtml(data.message || '获取歌单失败') + '</div>';
                }
            })
            .catch(error => {
                showToast('获取网易云歌单失败:', error);
                playlistsContainer.innerHTML = '<div class="error-message">网络错误，请稍后重试</div>';
            })
            .finally(() => {
                isLoadingPlaylists = false; // 无论成功或失败，都重置加载状态
            });
    }

    // 格式化播放次数
    function formatPlayCount(count) {
        if (typeof count !== 'number') count = parseInt(count) || 0;

        if (count >= 100000000) {
            return (count / 100000000).toFixed(1) + '亿';
        } else if (count >= 10000) {
            return (count / 10000).toFixed(1) + '万';
        }
        return count.toString();
    }

    // 初始化弹窗
    function initModal() {
        // 关闭按钮点击事件
        modalElements.closeModal.addEventListener('click', () => {
            modalElements.modal.classList.remove('active');
        });

        // 点击弹窗外部关闭
        modalElements.modal.addEventListener('click', (e) => {
            if (e.target === modalElements.modal) {
                modalElements.modal.classList.remove('active');
            }
        });

        // 键盘ESC键关闭
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && modalElements.modal.classList.contains('active')) {
                modalElements.modal.classList.remove('active');
            }
        });

        // 一键转存按钮事件 - 只添加一次
        document.getElementById('transfer-playlist-btn').addEventListener('click', () => {
            if (dataStore.currentPlaylist) {
                transferPlaylist(dataStore.currentPlaylist.id);
            }
        });
    }

    // 显示歌单详情
    let isLoadingPlaylistDetail = false; // 防重复执行标志
    async function showPlaylistDetail(playlistId) {
        if (isLoadingPlaylistDetail) {
            return; // 如果正在加载，直接返回
        }

        isLoadingPlaylistDetail = true; // 设置加载状态为true
        // 查找歌单数据
        const playlist = dataStore.allPlaylists.find(p => p.id === playlistId);
        if (!playlist) return;

        // 保存当前歌单到数据存储
        dataStore.currentPlaylist = playlist;

        // 更新弹窗基础信息
        modalElements.modalTitle.textContent = `歌单详情 - ${playlist.name}`;
        modalElements.detailCover.src = playlist.cover;
        modalElements.detailCover.alt = playlist.name;
        modalElements.detailName.textContent = playlist.name;
        modalElements.detailCreator.textContent = playlist.creator;
        modalElements.detailPlaycount.textContent = formatPlayCount(playlist.playCount);
        modalElements.detailSongcount.textContent = playlist.songCount;

        // 清空歌曲列表并显示加载状态
        modalElements.songList.innerHTML = '<div class="loading">加载歌曲列表中...</div>';

        try {
            // 先检查缓存的歌曲数据
            if (playlist.songs && playlist.songs.length > 0) {
                renderSongs(playlist.songs);
            } else {
                // 通过API获取歌曲列表
                const data = await fetch(`/music/playlist/${playlistId}`);
                const result = await data.json();

                if (result && result.result && result.result.tracks) {
                    // 缓存歌曲数据
                    playlist.songs = result.result.tracks;
                    renderSongs(result.result.tracks);
                } else {
                    modalElements.songList.innerHTML = `
                        <div class="error-message">
                            加载歌曲列表失败
                        </div>
                    `;
                }
            }
        } catch (error) {
            showToast('获取歌曲列表失败', 'error');
            modalElements.songList.innerHTML = `
                <div class="error-message">
                    加载歌曲列表出错
                    <button class="retry-button" onclick="showPlaylistDetail(${playlistId})">重试</button>
                </div>
            `;
        } finally {
            isLoadingPlaylistDetail = false; // 无论成功或失败，都重置加载状态
        }

        // 显示弹窗
        modalElements.modal.classList.add('active');

        // 渲染歌曲列表
        function renderSongs(tracks) {
            // 清空歌曲列表
            modalElements.songList.innerHTML = '';

            // 遍历渲染每首歌曲
            tracks.forEach((song, index) => {
                // 格式化时长（毫秒转换为分:秒）
                const durationMs = song.duration;
                const minutes = Math.floor(durationMs / 60000);
                const seconds = Math.floor((durationMs % 60000) / 1000);
                const formattedDuration = `${minutes}:${seconds.toString().padStart(2, '0')}`;

                // 获取艺术家名称
                const artists = song.artists ? 
                    song.artists.map(artist => artist.name).join('/') : 
                    (song.ar ? song.ar.map(artist => artist.name).join('/') : '未知艺术家');

                // 创建歌曲项
                const li = document.createElement('li');
                li.dataset.songId = song.id;
                li.className = 'song-item';

                // 设置歌曲项内容
                li.innerHTML = `
                    <div class="song-index">${index + 1}</div>
                    <div class="song-info">
                        <div class="song-name">${window.escapeHtml(song.name)}</div>
                        <div class="song-artist">${artists}</div>
                    </div>
                    <div class="song-duration">${formattedDuration}</div>
                `;

                // 添加点击播放事件
                li.addEventListener('click', (e) => {
                    e.stopPropagation();

                    // 标准化歌曲数据结构，确保与播放器兼容
                    const normalizedTracks = normalizeTracks(tracks);
                    const normalizedSong = normalizedTracks[index];

                    // 尝试多种播放方法，确保兼容性
                    playMusicWithFallback(normalizedTracks, index, normalizedSong, li);
                });

                // 标准化歌曲数据结构函数
                function normalizeTracks(tracks) {
                    return tracks.map(track => {
                        // 深拷贝以避免修改原始数据
                        const normalized = JSON.parse(JSON.stringify(track));

                        // 确保album字段存在且格式正确
                        if (!normalized.album && normalized.al) {
                            // 将al字段转换为标准album格式
                            normalized.album = {
                                id: normalized.al.id,
                                name: normalized.al.name,
                                picUrl: normalized.al.picUrl || normalized.al.pic || 'https://picsum.photos/56/56?random=1'
                            };
                        }

                        // 确保artists字段存在且格式正确
                        if (!normalized.artists && normalized.ar) {
                            // 将ar字段转换为标准artists格式
                            normalized.artists = normalized.ar.map(artist => ({
                                id: artist.id,
                                name: artist.name
                            }));
                        }

                        // 确保必要字段都存在
                        normalized.id = normalized.id || Math.random().toString(36).substr(2, 9);
                        normalized.name = normalized.name || '未知歌曲';
                        normalized.duration = normalized.duration || 0;

                        return normalized;
                    });
                }

                // 多层回退的播放函数
                function playMusicWithFallback(tracks, index, song, element) {
                    // 方案1: 使用标准的播放列表播放方法
                    if (typeof window.playTrackFromPlaylist === 'function') {
                        try {
                            window.playTrackFromPlaylist(tracks, index);
                            updateUIFeedback(element, true);
                            return true;
                        } catch (error) {
                            // console.error('播放方法1失败:', error);
                        }
                    }

                    // 方案2: 手动设置播放列表并调用播放函数
                    if (typeof window.playTrack === 'function' && typeof window.currentPlaylist !== 'undefined') {
                        try {
                            window.currentPlaylist = tracks;
                            window.playTrack(index);
                            updateUIFeedback(element, true);
                            return true;
                        } catch (error) {
                            // console.error('播放方法2失败:', error);
                        }
                    }

                    // 方案3: 直接尝试播放单个歌曲（不依赖完整播放列表）
                    if (typeof window.playSingleTrack === 'function') {
                        try {
                            window.playSingleTrack(song);
                            updateUIFeedback(element, true);
                            return true;
                        } catch (error) {
                            // console.error('播放方法3失败:', error);
                        }
                    }

                    // 所有方案都失败，提供UI反馈
                    updateUIFeedback(element, false);

                    // 可以考虑通过模拟事件来触发播放器
                    try {
                        // 创建并分发一个自定义事件
                        const playEvent = new CustomEvent('customPlayTrack', {
                            detail: { tracks: tracks, index: index, song: song },
                            bubbles: true,
                            cancelable: true
                        });
                        document.dispatchEvent(playEvent);
                    } catch (error) {
                        // 事件触发失败，给出友好提示
                        showToast('播放歌曲失败，请重试', 'error');
                    }

                    return false;
                }

                // 更新UI反馈
                function updateUIFeedback(element, success) {
                    // 添加视觉反馈
                    element.classList.add(success ? 'playing' : 'play-error');

                    // 添加动画效果
                    element.style.transition = 'background-color 0.3s ease';
                    element.style.backgroundColor = success ? 'rgba(255, 255, 255, 0.1)' : 'rgba(255, 77, 79, 0.1)';

                    // 短暂延迟后恢复原始样式
                    setTimeout(() => {
                        element.classList.remove('playing', 'play-error');
                        element.style.backgroundColor = '';
                    }, 200);
                }

                // 添加到歌曲列表
                modalElements.songList.appendChild(li);
            });
        }

        // 初始化弹窗功能（只执行一次）
        if (!window.modalInitialized) {
            initModal();
            window.modalInitialized = true;
        }
    }

    // 一键转存歌单函数
    async function transferPlaylist(playlistId) {
        try {
            // 显示加载状态
            const transferBtn = document.getElementById('transfer-playlist-btn');
            const originalText = transferBtn.innerHTML;
            transferBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 转存中...';
            transferBtn.disabled = true;

            // 获取歌单详情
            const response = await fetch(`/music/playlist/${playlistId}`);
            const data = await response.json();

            if (!data.result && !data.playlist) {
                showToast('获取歌单详情失败', 'error');
                return;
            }

            const playlist = data.result || data.playlist;

            // 创建同名同描述的歌单
            const createResponse = await fetch('/user/create_playlist', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    name: playlist.name,
                    cover_url: playlist.coverImgUrl,
                    description: playlist.description || ''
                })
            });

            const createResult = await createResponse.json();

            if (!createResult.playlist_id) {
                showToast('创建歌单失败: ' + (createResult.message || '未知错误'), 'error');
                return;
            }

            const newPlaylistId = createResult.playlist_id;

            // 获取所有歌曲ID
            const tracks = playlist.tracks || playlist['t-tracks'] || [];
            const songIds = tracks.map(track => track.id);

            // 批量添加歌曲到歌单 - 并行处理优化
            let successCount = 0;
            let failCount = 0;

            // 定义每批处理的歌曲数量
            const batchSize = 10;

            // 分批处理歌曲
            for (let i = 0; i < songIds.length; i += batchSize) {
                const batch = songIds.slice(i, i + batchSize);

                // 创建并行请求
                const requests = batch.map(songId => {
                    return fetch(`/user/playlist/${newPlaylistId}/add_song`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            song_id: songId
                        })
                    }).then(response => response.json())
                      .then(addResult => {
                          if (addResult.message === '歌曲添加成功') {
                              successCount++;
                          } else {
                              failCount++;
                              console.warn(`添加歌曲 ${songId} 失败: ${addResult.message || '未知错误'}`);
                          }
                      })
                      .catch(error => {
                          failCount++;
                          console.error(`添加歌曲 ${songId} 时发生错误:`, error);
                      });
                });

                // 等待当前批次所有请求完成
                await Promise.allSettled(requests);
            }

            // 在控制台输出添加结果
            console.log(`歌曲添加完成: 成功 ${successCount} 首，失败 ${failCount} 首`);

            // 显示成功消息
            showToast('歌单转存成功!', 'success');

            // 刷新用户歌单列表和侧边栏歌单信息
            if (typeof loadUserPlaylists === 'function') {
                console.log('调用loadUserPlaylists()函数刷新侧边栏');
                loadUserPlaylists();
            } else if (typeof window.updateSidebarPlaylist === 'function') {
                console.log('调用window.updateSidebarPlaylist()函数刷新侧边栏');
                window.updateSidebarPlaylist();
            } else {
                console.log('无法找到刷新侧边栏的函数，将刷新整个页面');
                // 如果无法找到刷新函数，刷新整个页面
                setTimeout(() => {
                    window.location.reload();
                }, 1000);
            }

        } catch (error) {
            console.error('转存歌单失败:', error);
            showToast('转存歌单失败: ' + error.message, 'error');
        } finally {
            // 恢复按钮状态
            const transferBtn = document.getElementById('transfer-playlist-btn');
            transferBtn.innerHTML = '<i class="fa-solid fa-copy"></i> 一键转存';
            transferBtn.disabled = false;
        }
    }
}

// 兼容 SPA 动态注入：脚本被 fetch 注入时 DOMContentLoaded 已经触发过，需要立即执行
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNeteasePlaylistsPage);
} else {
    initNeteasePlaylistsPage();
}
