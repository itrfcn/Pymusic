/* 脚本来源：templates/partials/playlist_detail.html */
// 歌单详情页相关JavaScript代码

// 获取歌单ID（从URL路径中解析）
function getPlaylistId() {
    // 匹配 /playlist_detail?id= 后面的纯数字ID
    const pathRegex = /\/playlist_detail\?id=(\d+)$/;
    const match = window.location.pathname.match(pathRegex);
    if (match && match[1]) {
        return match[1];
    }
    // 如果没有匹配到，尝试从查询参数获取
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get('id') || null; // 不提供默认ID
}

// 加载歌单详情
// 添加一个标志变量来控制请求，避免重复调用
// 使用条件声明避免变量重复定义
if (typeof lastPlaylistId === 'undefined') {
    window.lastPlaylistId = null;
}

async function loadPlaylistDetail(requestedId = null) {
    // 优先使用传入的ID，如果没有则从URL获取
    const playlistId = requestedId || getPlaylistId();

    // 更新最后加载的歌单ID（即使是同一个歌单也允许重新加载）
    window.lastPlaylistId = playlistId;

    // 检查是否有有效的歌单ID，且必须是纯数字
    if (!playlistId || !/^\d+$/.test(playlistId)) {
        const songsList = document.getElementById('pl-songs-list');
        if (songsList) {
            songsList.innerHTML = '<tr><td colspan="6" style="text-align: center; padding: 40px; color: var(--text-muted);">' +
                '无效的歌单ID</td></tr>';
        }
        showToast('未提供有效的歌单ID', 'error');
        return;
    }
    try {
        // 显示加载状态
        const songsList = document.getElementById('pl-songs-list');
        if (songsList) {
            songsList.innerHTML = '<tr class="pl-loading-row" role="row"><td colspan="6" role="cell">加载中...</td></tr>';
        }

        // 从正确的接口获取数据
        const response = await fetch(`/user/playlist/${playlistId}`);
        const playlistData = await response.json();

        if (response.ok) {
            // 成功获取数据，渲染歌单详情
            renderPlaylistDetail(playlistData);
        } else {
            // 处理错误情况
            showToast(playlistData.message || '获取歌单详情失败', 'error');
            // 显示空状态
            if (songsList) {
                songsList.innerHTML = '<tr><td colspan="6" style="text-align: center; padding: 40px; color: var(--text-muted);">' +
                    '无法加载歌单数据</td></tr>';
            }
        }
    } catch (error) {
        showToast('网络错误，请稍后重试', 'error');
        // 显示错误状态
        const songsList = document.getElementById('pl-songs-list');
        if (songsList) {
            songsList.innerHTML = '<tr><td colspan="6" style="text-align: center; padding: 40px; color: var(--text-muted);">' +
                '网络错误，请检查网络连接</td></tr>';
        }
    }
}

// 初始化歌单详情页
function renderPlaylistDetail(playlistData) {
    // 填充歌单基本信息
    const plTitle = document.querySelector('.pl-title');
    const plDescription = document.querySelector('.pl-description');
    const plCoverImg = document.getElementById('pl-cover-img');
    const plPlayCount = document.getElementById('pl-play-count');
    const plSongCount = document.querySelector('.pl-song-count');
    const plCreateTime = document.querySelector('.pl-create-time');

    if (plTitle) {
        plTitle.textContent = playlistData.playlist?.name || '未命名歌单';
        plTitle.title = playlistData.playlist?.name || '未命名歌单';
    }

    if (plDescription) {
        plDescription.textContent = playlistData.playlist?.description || '暂无描述';
        plDescription.title = playlistData.playlist?.description || '暂无描述';
    }

    if (plCoverImg) {
        // 处理封面图 - 支持base64编码的图片
        if (playlistData.playlist?.cover_url && playlistData.playlist.cover_url.trim()) {
            // 如果是base64编码但缺少data:image前缀，添加前缀
            const coverUrl = playlistData.playlist.cover_url;
            if (coverUrl.startsWith('data:image') || coverUrl.startsWith('http')) {
                plCoverImg.src = coverUrl;
            } else if (coverUrl.length > 100) { // 粗略判断是否为base64字符串
                // 尝试添加正确的MIME类型前缀
                const mimeType = coverUrl.startsWith('/9j/') ? 'image/jpeg' : 'image/png';
                plCoverImg.src = `data:${mimeType};base64,${coverUrl}`;
            } else {
                plCoverImg.src = '/static/img/logo.png';
            }
        } else {
            // 如果没有封面，使用默认封面
            plCoverImg.src = '/static/img/logo.png';
        }
        plCoverImg.alt = playlistData.playlist?.name || '歌单封面';
    }

    if (plSongCount) {
        plSongCount.innerHTML = `<i class="fa-solid fa-music"></i> ${playlistData.song_count || 0}首`;
    }

    if (plCreateTime) {
        // 格式化创建时间
        const createTime = playlistData.playlist?.create_time;
        if (createTime) {
            plCreateTime.innerHTML = `<i class="fa-solid fa-calendar"></i> 创建于：${window.escapeHtml(formatDate(createTime))}`;
        } else {
            plCreateTime.innerHTML = '<i class="fa-solid fa-calendar"></i> 创建时间未知';
        }
    }

    // 渲染歌曲列表
    renderSongList(playlistData.songs || []);

    // 为编辑模态框填充初始值
    const editNameInput = document.getElementById('pl-edit-name');
    const editDescriptionInput = document.getElementById('pl-edit-description');
    if (editNameInput) {
        editNameInput.value = playlistData.playlist?.name || '';
    }
    if (editDescriptionInput) {
        editDescriptionInput.value = playlistData.playlist?.description || '';
    }

    // 更新封面预览
    const coverPreview = document.getElementById('pl-edit-cover-preview');
    if (coverPreview) {
        const coverUrl = playlistData.playlist?.cover_url;
        if (coverUrl) {
            let displayUrl = coverUrl;
            if (!coverUrl.startsWith('data:image') && !coverUrl.startsWith('http') && coverUrl.length > 100) {
                const mimeType = coverUrl.startsWith('/9j/') ? 'image/jpeg' : 'image/png';
                displayUrl = `data:${mimeType};base64,${coverUrl}`;
            }
            coverPreview.style.backgroundImage = `url(${displayUrl})`;
            const icon = coverPreview.querySelector('i');
            const span = coverPreview.querySelector('span');
            if (icon) icon.style.display = 'none';
            if (span) span.style.display = 'none';
        } else {
            coverPreview.style.backgroundImage = 'none';
            const icon = coverPreview.querySelector('i');
            const span = coverPreview.querySelector('span');
            if (icon) icon.style.display = 'block';
            if (span) span.style.display = 'block';
        }
    }

    // 添加动态事件监听器
    attachDynamicEventListeners();
}

// 暴露初始化函数给全局window对象，使其可以被main.js调用
window.initPlaylistDetail = function() {
    // 重新加载当前URL中的歌单详情
    loadPlaylistDetail();
}

// 格式化日期（支持多种输入类型）
function formatDate(dateInput, defaultValue = '未知时间') {
  // 空值直接返回默认值
  if (!dateInput && dateInput !== 0) return defaultValue;

  // 统一转换为 Date 对象（兼容多种输入类型）
  const date = new Date(dateInput);

  // 校验日期有效性（避免 Invalid Date 情况）
  if (isNaN(date.getTime())) return defaultValue;

  // 提取日期组件并补零（保持原逻辑，优化写法）
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}



// 渲染歌曲列表
function renderSongList(songs) {
    const songListContainer = document.getElementById('pl-songs-list');
    songListContainer.innerHTML = '';

    if (songs.length === 0) {
        document.getElementById('pl-empty-songs').classList.remove('hidden');
        document.querySelector('.pl-total-songs').textContent = '共0首';
        return;
    }

    document.getElementById('pl-empty-songs').classList.add('hidden');

    // 保存当前歌单歌曲列表到全局变量，供播放函数使用
    window.currentPlaylistSongs = songs;

    songs.forEach((song, index) => {
        const row = document.createElement('tr');
        row.role = 'row';
        row.dataset.songId = song.song_id || song.id; // 优先使用song_id字段，兼容id字段
        row.dataset.songUrl = song.file_url || song.url; // 兼容不同的URL字段名

        row.innerHTML = `
            <td role="cell" class="pl-col-index">${index + 1}</td>
            <td role="cell" class="pl-col-title">
                <div class="pl-song-name">${window.escapeHtml(song.name)}</div>
            </td>
            <td role="cell" class="pl-col-artist">${song.artist}</td>
            <td role="cell" class="pl-col-album">${song.album}</td>

            <td role="cell" class="pl-col-action">
                <button class="pl-btn-play-song" aria-label="播放歌曲" title="播放">
                    <i class="fa-solid fa-play"></i>
                </button>
                <button class="pl-btn-remove-song" aria-label="从歌单移除" title="移除">
                    <i class="fa-solid fa-trash-can"></i>
                </button>
            </td>
        `;

        songListContainer.appendChild(row);
    });

    // 更新歌曲总数
    document.querySelector('.pl-total-songs').textContent = `共${songs.length}首`;

    // 附加动态事件监听器
    attachDynamicEventListeners();
}

// 附加动态事件监听器
function attachDynamicEventListeners() {
    // 播放按钮点击事件
    document.querySelectorAll('.pl-btn-play-song').forEach(btn => {
        btn.addEventListener('click', function(e) {
            e.stopPropagation();
            const row = this.closest('tr');
            const songId = row.dataset.songId;
            const songUrl = row.dataset.songUrl;
            const songName = row.querySelector('.pl-song-name').textContent;
            const artistName = row.querySelector('.pl-col-artist').textContent;

            // 调用正确的播放函数 - 传递完整的歌曲列表和当前歌曲索引
            const songIndex = Array.from(document.getElementById('pl-songs-list').querySelectorAll('tr')).findIndex(tr => tr === row);
            if (window.playTrackFromPlaylist && window.currentPlaylistSongs) {
                window.playTrackFromPlaylist(window.currentPlaylistSongs, songIndex);
            }
        });
    });

    // 移除歌曲按钮点击事件
    document.querySelectorAll('.pl-btn-remove-song').forEach(btn => {
        btn.addEventListener('click', function(e) {
            e.stopPropagation();
            const row = this.closest('tr');
            const songId = row.dataset.songId;
            const songName = row.querySelector('.pl-song-name').textContent;

            // 验证songId是否有效
            if (!songId || songId === 'undefined' || songId === '') {
                showToast('无法移除歌曲：未找到有效的歌曲ID', 'error');
                return;
            }

            // 直接移除歌曲，不显示确认弹窗
            removeSongFromPlaylist(songId);
        });
    });

    // 整行点击播放
    document.querySelectorAll('.pl-songs-table tbody tr').forEach(row => {
        row.addEventListener('click', function() {
            const playBtn = this.querySelector('.pl-btn-play-song');
            if (playBtn) {
                playBtn.click();
            }
        });
    });
}

// 从歌单移除歌曲
async function removeSongFromPlaylist(songId) {
    const playlistId = getPlaylistId();

    // 验证songId和playlistId
    if (!songId || songId === 'undefined' || songId === '') {
        showToast('无法移除歌曲：无效的歌曲ID', 'error');
        return;
    }

    if (!playlistId || !/^\d+$/.test(playlistId)) {
        showToast('无法移除歌曲：未找到有效的歌单ID', 'error');
        return;
    }

    try {
        const response = await fetch(`/user/playlist/${playlistId}/remove_song/${songId}`, {
            method: 'DELETE'
        });

        let data = { message: '歌曲删除成功' };
        try {
            data = await response.json();
        } catch (e) {
            // 忽略JSON解析错误
        }

        // 清除缓存，强制重新加载歌单详情
        window.lastPlaylistId = null;
        await loadPlaylistDetail();

        // 获取更新后的歌曲数量并更新侧边栏
        const totalSongs = document.querySelectorAll('#pl-songs-list tr').length;
        updateSidebarPlaylistInfo(playlistId, null, totalSongs);

        showToast('歌曲已从歌单中移除');

    } catch (error) {
        // 使用showToast替代alert显示错误信息
        showToast('删除歌曲时发生错误，但歌曲可能已从数据库中删除', 'error');

        // 作为备用方案，仍然尝试从UI中移除歌曲
        const row = document.querySelector(`tr[data-song-id="${songId}"]`);
        if (row) {
            row.style.opacity = '0';
            row.style.transition = 'opacity 0.3s ease';
            setTimeout(() => {
                row.remove();
                // 更新歌曲总数
                const totalSongs = document.querySelectorAll('#pl-songs-list tr').length;
                document.querySelector('.pl-total-songs').textContent = `共${totalSongs}首`;

                if (totalSongs === 0) {
                    document.getElementById('pl-empty-songs').classList.remove('hidden');
                }

                // 更新侧边栏歌曲数量
                updateSidebarPlaylistInfo(playlistId, null, totalSongs);

                // 即使出现错误，也尝试重新加载歌单详情以确保数据一致性
                window.lastPlaylistId = null;
                loadPlaylistDetail().catch(() => {});
            }, 300);
        }
    }
}

// 打开编辑歌单模态框
function openEditModal() {
    const modal = document.getElementById('pl-edit-modal');
    modal.style.display = 'flex';

    // 阻止背景滚动
    document.body.style.overflow = 'hidden';
}

// 打开删除歌单模态框
function openDeleteModal() {
    const modal = document.getElementById('pl-delete-modal');
    modal.style.display = 'flex';

    // 阻止背景滚动
    document.body.style.overflow = 'hidden';
}



// 关闭所有模态框
function closeAllModals() {
    document.querySelectorAll('.pl-modal').forEach(modal => {
        modal.style.display = 'none';
    });

    // 恢复背景滚动
    document.body.style.overflow = 'auto';
}

// 打开添加歌曲模态框
function openAddSongModal() {
    const modal = document.getElementById('pl-add-songs-modal');
    if (modal) {
        modal.style.display = 'flex';

        // 阻止背景滚动
        document.body.style.overflow = 'hidden';
    }
}

// 编辑歌单
async function updatePlaylist() {
    const playlistId = getPlaylistId();
    const title = document.getElementById('pl-edit-name').value.trim();
    const description = document.getElementById('pl-edit-description').value.trim();

    if (!title) {
        showToast('请输入歌单名称', 'error');
        return;
    }

    try {
        // 准备JSON数据
        const data = {
            name: title,
            description: description
        };

        // 处理封面图片上传
        const coverInput = document.getElementById('pl-edit-cover');
        if (coverInput.files && coverInput.files[0]) {
            // 使用FileReader将图片转换为base64
            const reader = new FileReader();

            // 等待文件读取完成
            await new Promise((resolve, reject) => {
                reader.onload = function(e) {
                    // 提取base64部分（去掉data:image/xxx;base64,前缀）
                    const base64String = e.target.result.split(',')[1];
                    data.cover_url = base64String;
                    resolve();
                };

                reader.onerror = function(error) {
                    reject(error);
                };

                // 读取文件为DataURL
                reader.readAsDataURL(coverInput.files[0]);
            });


        } else {
            // 没有上传新图片，保持原有封面不变
            // 不需要设置cover_url字段，后端会保留原有值
        }

        const response = await fetch(`/user/playlist/${playlistId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        });

        // 检查响应类型是否为JSON
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Failed to update playlist');
            }
        } else {
            if (!response.ok) {
                throw new Error(`服务器错误: ${response.status}`);
            }
        }

        // 强制重新加载歌单详情，确保获取最新数据
        // 清除lastPlaylistId缓存，强制重新加载
        window.lastPlaylistId = null;
        await loadPlaylistDetail();

        // 直接更新侧边栏中对应歌单的名称
        updateSidebarPlaylistName(getPlaylistId(), title);
        closeAllModals();
        showToast('歌单更新成功');
    } catch (error) {
        // 本地强制更新UI显示
        if (document.querySelector('.pl-title')) {
            document.querySelector('.pl-title').textContent = title;
            document.querySelector('.pl-title').title = title;
        }
        if (document.querySelector('.pl-description')) {
            document.querySelector('.pl-description').textContent = description;
            document.querySelector('.pl-description').title = description;
        }

        // 更新编辑模态框中的值，确保下次打开时显示最新值
        if (document.getElementById('pl-edit-name')) {
            document.getElementById('pl-edit-name').value = title;
        }
        if (document.getElementById('pl-edit-description')) {
            document.getElementById('pl-edit-description').value = description;
        }

        // 直接更新侧边栏中对应歌单的名称
        updateSidebarPlaylistName(getPlaylistId(), title);
        closeAllModals();
        showToast('歌单更新成功');
    }
}

// 删除歌单
async function deletePlaylist() {
    const playlistId = getPlaylistId();
    try {
        const response = await fetch(`/user/playlist/${playlistId}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        // 检查响应类型是否为JSON
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
            // 解析响应数据
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Failed to delete playlist');
            }

            // 显示成功消息
            showToast(data.message || '歌单删除成功');
        } else {
            // 非JSON响应处理
            if (!response.ok) {
                throw new Error(`服务器错误: ${response.status}`);
            }
            showToast('歌单删除成功');
        }

        // 删除成功后：关闭模态框、刷新侧边栏歌单，SPA 跳回发现页
        // （不整页刷新，保持播放器状态与页面体验）
        closeAllModals();
        document.body.style.overflow = '';
        if (typeof window.updateSidebarPlaylist === 'function') {
            window.updateSidebarPlaylist();
        }
        setTimeout(() => {
            if (typeof window.loadPage === 'function') {
                window.loadPage('/');
            } else {
                // 兜底：SPA 路由不可用时才整页跳转
                window.location.href = '/';
            }
        }, 600);
    } catch (error) {
        // 显示错误消息
        showToast(error.message || '删除歌单失败', 'error');
    }
}


// 更新侧边栏中歌单名称/数量的函数
// 注意：不能叫 updateSidebarPlaylist —— main.js 里同名函数（全量刷新侧边栏歌单列表）
// 会被这里的全局函数声明覆盖，导致删除歌单后侧边栏无法刷新
function updateSidebarPlaylistInfo(playlistId, newName = null, newSongCount = null) {
    // 查找侧边栏中对应歌单ID的元素
    const playlistLinks = document.querySelectorAll('.playlist-nav-link[data-playlist-id="' + playlistId + '"]');

    playlistLinks.forEach(link => {
        // 更新歌单名称（如果提供）
        if (newName) {
            const nameElement = link.querySelector('.playlist-name');
            if (nameElement) {
                nameElement.textContent = newName;
            }
        }

        // 更新歌曲数量（如果提供）
        if (newSongCount !== null) {
            // 优先使用playlist-count类名，因为这是main.js中使用的类名
            const songCountElement = link.querySelector('.playlist-count') || 
                                   link.querySelector('.song-count') ||
                                   link.querySelector('.playlist-song-count');

            if (songCountElement) {
                songCountElement.textContent = `${newSongCount}首`;
            }
        }
    });

    // 同时更新侧边栏中可能存在的其他歌单引用
    const allPlaylistElements = document.querySelectorAll('[data-playlist-id="' + playlistId + '"]');
    allPlaylistElements.forEach(element => {
        if (!element.classList.contains('playlist-nav-link')) {
            // 更新歌曲数量
            if (newSongCount !== null) {
                // 优先使用playlist-count类名
                const songCountElement = element.querySelector('.playlist-count') || 
                                       element.querySelector('.song-count');
                if (songCountElement) {
                    songCountElement.textContent = `${newSongCount}首`;
                }
            }
        }
    });
}

// 保持向后兼容
function updateSidebarPlaylistName(playlistId, newName) {
    updateSidebarPlaylistInfo(playlistId, newName);
}

// 显示Toast通知 - 使用更简洁的方式
function showToast(message, type = 'success') {
    let toast = document.getElementById('silent-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'silent-toast';
        toast.style.cssText = `
            position: fixed;
            top: 10px;
            right: 10px;
            padding: 5px 10px;
            background: transparent;
            color: transparent;
            border: none;
            pointer-events: none;
            z-index: 9999;
            opacity: 0;
            transition: opacity 0.3s;
        `;
        document.body.appendChild(toast);
    }

    toast.textContent = message;
    toast.style.opacity = '0.01'; // 几乎不可见

    // 1秒后完全隐藏
    setTimeout(() => {
        toast.style.opacity = '0';
    }, 1000);
}

// 播放全部歌曲
function playAllSongs() {
    const firstPlayBtn = document.querySelector('.pl-btn-play-song');
    if (firstPlayBtn) {
        firstPlayBtn.click();
        showToast('开始播放歌单');
    } else {
        showToast('歌单中暂无歌曲', 'error');
    }
}

// 封面预览功能
function setupCoverPreview() {
    const coverInput = document.getElementById('pl-edit-cover');
    const coverPreview = document.getElementById('pl-edit-cover-preview');

    coverInput.addEventListener('change', function(e) {
        if (e.target.files && e.target.files[0]) {
            const reader = new FileReader();

            reader.onload = function(e) {
                coverPreview.style.backgroundImage = `url(${e.target.result})`;
                coverPreview.querySelector('i').style.display = 'none';
                coverPreview.querySelector('span').style.display = 'none';
            }

            reader.readAsDataURL(e.target.files[0]);
        }
    });
}


// 初始化所有事件监听器
function initEventListeners() {
    // 模态框相关 - 添加存在性检查
    const editBtn = document.getElementById('pl-edit-btn');
    const deleteBtn = document.getElementById('pl-delete-btn');

    if (editBtn) editBtn.addEventListener('click', openEditModal);
    if (deleteBtn) deleteBtn.addEventListener('click', openDeleteModal);

    // 为空歌单状态不添加按钮

    // 关闭模态框按钮 - 添加存在性检查
    const closeEditBtn = document.getElementById('pl-close-edit-btn');
    const closeDeleteBtn = document.getElementById('pl-close-delete-btn');

    if (closeEditBtn) closeEditBtn.addEventListener('click', closeAllModals);
    if (closeDeleteBtn) closeDeleteBtn.addEventListener('click', closeAllModals);

    // 模态框取消按钮 - 添加存在性检查
    const cancelEditBtn = document.getElementById('pl-cancel-edit-btn');
    const cancelDeleteBtn = document.getElementById('pl-cancel-delete-btn');

    if (cancelEditBtn) cancelEditBtn.addEventListener('click', closeAllModals);
    if (cancelDeleteBtn) cancelDeleteBtn.addEventListener('click', closeAllModals);

    // 模态框确认按钮 - 添加存在性检查
    const confirmEditBtn = document.getElementById('pl-confirm-edit-btn');
    const confirmDeleteBtn = document.getElementById('pl-confirm-delete-btn');

    if (confirmEditBtn) confirmEditBtn.addEventListener('click', updatePlaylist);
    if (confirmDeleteBtn) confirmDeleteBtn.addEventListener('click', deletePlaylist);

    // 播放全部按钮 - 添加存在性检查
    const playAllBtn = document.getElementById('pl-play-all-btn');
    const coverOverlay = document.querySelector('.pl-cover-overlay');

    if (playAllBtn) playAllBtn.addEventListener('click', playAllSongs);
    if (coverOverlay) coverOverlay.addEventListener('click', playAllSongs);

    // 点击模态框背景关闭
    document.querySelectorAll('.pl-modal').forEach(modal => {
        modal.addEventListener('click', function(e) {
            if (e.target === this) {
                closeAllModals();
            }
        });
    });

    // ESC键关闭模态框
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
            closeAllModals();
        }
    });

    // 设置封面预览
    setupCoverPreview();

}

// 统一初始化入口，避免重复调用
(() => {
  const init = () => {
    initEventListeners();
    loadPlaylistDetail();
  };
  document.readyState === 'loading'
    ? document.addEventListener('DOMContentLoaded', init)
    : init();
})();
