/* 脚本来源：templates/index.html */
// 添加到歌单功能
document.addEventListener('DOMContentLoaded', function() {
    const modal = document.getElementById('add-to-playlist-modal');
    const addToPlaylistBtn = document.getElementById('add-to-playlist-btn');
    const closeModalBtn = document.querySelector('.btn-close-modal');
    const playlistsContainer = document.getElementById('playlists-container');
    const playlistsLoading = document.getElementById('playlists-loading');
    const noPlaylists = document.getElementById('no-playlists');


    let currentSongId = null;
    let currentSongInfo = null;

    // 获取当前播放歌曲信息
    function getCurrentPlayingSong() {
        const songInfo = document.querySelector('.music-player .song-info');
        if (!songInfo) return null;

        const songName = songInfo.querySelector('h3')?.textContent || '未知歌曲';
        const artist = songInfo.querySelector('p')?.textContent || '未知歌手';
        const coverElement = songInfo.querySelector('img');
        const coverUrl = coverElement ? coverElement.src : '/static/img/placeholder.svg';

        // 假设audio元素存储了当前歌曲ID
        const audioElement = document.getElementById('audio-player');
        const songId = audioElement?.dataset.songId;

        return {
            id: songId,
            name: songName,
            artist: artist,
            cover: coverUrl
        };
    }

    // 显示弹窗
    function showModal() {
        currentSongInfo = getCurrentPlayingSong();
        if (!currentSongInfo || !currentSongInfo.id) {
            showToast('没有正在播放的歌曲', 'error');
            return;
        }

        currentSongId = currentSongInfo.id;

        // 更新弹窗中的歌曲信息
        document.getElementById('modal-song-name').textContent = currentSongInfo.name;
        document.getElementById('modal-song-artist').textContent = currentSongInfo.artist;
        document.getElementById('modal-song-cover').src = currentSongInfo.cover;

        // 加载用户歌单
        loadUserPlaylists();

        // 显示弹窗
        modal.classList.add('show');
        document.body.style.overflow = 'hidden'; // 防止背景滚动
    }

    // 隐藏弹窗
    function hideModal() {
        modal.classList.remove('show');
        document.body.style.overflow = '';
    }

    // 加载用户歌单
    function loadUserPlaylists() {
        playlistsLoading.style.display = 'block';
        playlistsContainer.style.display = 'none';
        noPlaylists.style.display = 'none';

        fetch('/user/playlists')
            .then(response => {
                if (!response.ok) throw new Error('获取歌单失败');
                return response.json();
            })
            .then(data => {
                playlistsLoading.style.display = 'none';

                if (data.playlists && data.playlists.length > 0) {
                    playlistsContainer.style.display = 'block';
                    renderPlaylists(data.playlists);
                } else {
                    noPlaylists.style.display = 'block';
                }
            })
            .catch(error => {
                console.error('加载歌单失败:', error);
                playlistsLoading.style.display = 'none';
                noPlaylists.style.display = 'block';
                showToast('加载歌单失败', 'error');
            });
    }

    // 渲染歌单列表
    function renderPlaylists(playlists) {
        playlistsContainer.innerHTML = '';

        playlists.forEach(playlist => {
            const playlistItem = document.createElement('div');
            playlistItem.className = 'playlist-item';
            playlistItem.dataset.playlistId = playlist.id;

            playlistItem.innerHTML = `
                <input type="checkbox" id="playlist-${playlist.id}">
                <div class="playlist-info">
                    <div class="playlist-name">${window.escapeHtml(playlist.name)}</div>
                    <div class="song-count">${playlist.song_count}首</div>
                </div>
            `;

            // 添加点击事件
            playlistItem.addEventListener('click', function(e) {
                // 如果点击的是复选框，不要阻止事件冒泡
                if (e.target.type === 'checkbox') return;

                const checkbox = this.querySelector('input[type="checkbox"]');
                checkbox.checked = !checkbox.checked;
            });

            playlistsContainer.appendChild(playlistItem);
        });

        // 添加确认按钮
        const confirmBtn = document.createElement('button');
        confirmBtn.className = 'btn btn-primary';
        confirmBtn.textContent = '确认添加';
        confirmBtn.style.marginTop = '20px';
        confirmBtn.style.width = '100%';
        confirmBtn.style.textAlign = 'center';
        confirmBtn.style.justifyContent = 'center';

        confirmBtn.addEventListener('click', addToSelectedPlaylists);
        playlistsContainer.appendChild(confirmBtn);
    }

    // 添加歌曲到选中的歌单
    function addToSelectedPlaylists() {
        const selectedPlaylists = [];
        playlistsContainer.querySelectorAll('input[type="checkbox"]:checked').forEach(checkbox => {
            const playlistId = checkbox.parentElement.dataset.playlistId;
            const playlistName = checkbox.parentElement.querySelector('.playlist-name').textContent;
            selectedPlaylists.push({ id: playlistId, name: playlistName });
        });

        if (selectedPlaylists.length === 0) {
            showToast('请选择至少一个歌单', 'warning');
            return;
        }

        // 依次添加到每个选中的歌单，单独处理每个请求，允许部分失败
        const promises = selectedPlaylists.map(playlist => {
            return fetch(`/user/playlist/${playlist.id}/add_song`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ song_id: currentSongId })
            })
            .then(response => {
                // 无论成功失败，都尝试解析JSON
                return response.json().then(data => {
                    console.log(`歌单${playlist.name}响应数据:`, JSON.stringify(data));
                    // 返回处理结果，包含状态、数据和歌单信息
                    return {
                        status: response.ok ? 'fulfilled' : 'rejected',
                        playlist: playlist,
                        data: data,
                        error: !response.ok ? (data.message || '添加失败') : null
                    };
                }).catch(error => {
                    console.error(`歌单${playlist.name}JSON解析错误:`, error);
                    return {
                        status: 'rejected',
                        playlist: playlist,
                        error: '添加失败，解析错误'
                    };
                });
            });
        });

        // 使用Promise.allSettled处理所有请求，无论成功失败都获取结果
        Promise.allSettled(promises)
            .then(results => {
                console.log('所有请求结果:', results);

                // 处理每个请求的结果
                const successPlaylists = [];
                const failedPlaylists = [];

                results.forEach(result => {
                    if (result.status === 'fulfilled' && result.value.status === 'fulfilled') {
                        // 成功添加的歌单
                        successPlaylists.push(result.value.playlist);
                        // 更新侧边栏歌单数量
                        if (typeof updateSidebarPlaylist === 'function') {
                            const playlistElement = document.querySelector(`.playlist-item[data-playlist-id="${result.value.playlist.id}"]`);
                            if (playlistElement) {
                                const songCountElement = playlistElement.querySelector('.song-count');
                                if (songCountElement) {
                                    const currentCount = parseInt(songCountElement.textContent) || 0;
                                    const newCount = currentCount + 1;
                                    updateSidebarPlaylist(result.value.playlist.id, null, newCount);
                                }
                            }
                        }
                    } else {
                        // 失败的歌单
                        failedPlaylists.push({
                            name: result.value.playlist.name,
                            error: result.value.error
                        });
                    }
                });

                // 生成提示消息
                let toastMessage = '';
                let toastType = 'success';

                if (successPlaylists.length > 0 && failedPlaylists.length === 0) {
                    // 全部成功
                    toastMessage = successPlaylists.length === 1 
                        ? `歌曲已成功添加到歌单《${successPlaylists[0].name}》`
                        : `歌曲已成功添加到${successPlaylists.length}个歌单`;
                } else if (successPlaylists.length === 0 && failedPlaylists.length > 0) {
                    // 全部失败
                    toastMessage = failedPlaylists.map(fp => `${fp.name}：${fp.error}`).join('；');
                    toastType = 'error';
                } else {
                    // 部分成功，部分失败
                    toastMessage = `成功添加到${successPlaylists.length}个歌单；失败：${failedPlaylists.map(fp => `${fp.name}(${fp.error})`).join('、')}`;
                    toastType = 'warning';
                }

                console.log('显示的toast消息:', toastMessage);
                showToast(toastMessage, toastType);

                // 如果有成功的歌单，且updateSidebarPlaylist不存在，则重新加载整个歌单列表
                if (successPlaylists.length > 0 && typeof updateSidebarPlaylist !== 'function' && typeof loadUserPlaylists === 'function') {
                    loadUserPlaylists();
                }

                hideModal();
            })
            .catch(error => {
                // 这个catch通常不会被触发，因为我们在Promise.allSettled中已经处理了所有情况
                console.error('添加到歌单过程中发生错误:', error);
                showToast('处理请求过程中发生错误，请重试', 'error');
            });
    }

    // 创建新歌单 - 按钮已删除

    // 事件监听
    if (addToPlaylistBtn) addToPlaylistBtn.addEventListener('click', showModal);
    if (closeModalBtn) closeModalBtn.addEventListener('click', hideModal);

    // 点击弹窗外部关闭弹窗
    modal.addEventListener('click', function(e) {
        if (e.target === modal) {
            hideModal();
        }
    });

    // ESC键关闭弹窗
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && modal.classList.contains('show')) {
            hideModal();
        }
    });
});
