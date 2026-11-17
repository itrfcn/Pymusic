/* 脚本来源：templates/index.html */
// 侧边栏切换功能
document.addEventListener('DOMContentLoaded', function() {
    const mobileMenuBtn = document.querySelector('.mobile-menu-btn');
    const sidebar = document.querySelector('.sidebar');
    const mainView = document.querySelector('.main-view');

    // 切换侧边栏显示/隐藏
    function toggleSidebar() {
        sidebar.classList.toggle('sidebar-closed');

        if (sidebar.classList.contains('sidebar-closed')) {
            mainView.classList.add('main-view-full');
        } else {
            mainView.classList.remove('main-view-full');
        }
    }

    // 添加事件监听器
    if (mobileMenuBtn) mobileMenuBtn.addEventListener('click', toggleSidebar);

    // 点击主内容区域关闭侧边栏（仅在移动端）
    mainView.addEventListener('click', function(e) {
        // 确保点击的不是菜单按钮或其子元素
        if (!e.target.closest('.mobile-menu-btn') && window.innerWidth <= 768 && !sidebar.classList.contains('sidebar-closed')) {
            sidebar.classList.add('sidebar-closed');
            mainView.classList.add('main-view-full');
        }
    });

    // 窗口大小变化时调整布局

    // 创建歌单弹窗功能
    const createPlaylistBtn = document.getElementById('create-playlist-btn');
    const modal = document.getElementById('create-playlist-modal');
    const closeModalBtn = document.getElementById('close-modal-btn');
    const cancelCreateBtn = document.getElementById('cancel-create-btn');
    const createPlaylistForm = document.getElementById('create-playlist-form');
    const userPlaylists = document.getElementById('user-playlists');
    const coverPreview = document.getElementById('cover-preview');
    const playlistCover = document.getElementById('playlist-cover');

    // 封面上传处理
    coverPreview.addEventListener('click', function() {
        playlistCover.click();
    });

    // 显示选择的封面图片
    playlistCover.addEventListener('change', function(e) {
        const file = e.target.files[0];
        if (file) {
            // 检查文件大小
            if (file.size > 5 * 1024 * 1024) {
                Toast.error('图片大小不能超过5MB');
                this.value = '';
                return;
            }

            // 检查文件类型
            const validTypes = ['image/jpeg', 'image/png', 'image/gif'];
            if (!validTypes.includes(file.type)) {
                Toast.error('只支持jpg、png、gif格式图片');
                this.value = '';
                return;
            }

            // 显示预览
            const reader = new FileReader();
            reader.onload = function(e) {
                // 移除旧的图片和删除按钮
                const oldImg = coverPreview.querySelector('img');
                const oldRemoveBtn = coverPreview.querySelector('.cover-remove-btn');
                if (oldImg) coverPreview.removeChild(oldImg);
                if (oldRemoveBtn) coverPreview.removeChild(oldRemoveBtn);

                // 保存Base64格式的图片数据
                window.playlistCoverBase64 = e.target.result;

                // 创建新图片
                const img = document.createElement('img');
                img.src = window.playlistCoverBase64;
                coverPreview.appendChild(img);
                coverPreview.classList.add('has-image');

                // 添加删除按钮
                const removeBtn = document.createElement('button');
                removeBtn.className = 'cover-remove-btn';
                removeBtn.innerHTML = '<i class="fa-solid fa-times"></i>';
                removeBtn.addEventListener('click', function(e) {
                    e.stopPropagation();
                    coverPreview.removeChild(img);
                    coverPreview.removeChild(removeBtn);
                    coverPreview.classList.remove('has-image');
                    playlistCover.value = '';
                    window.playlistCoverBase64 = '';
                });
                coverPreview.appendChild(removeBtn);
            };
            reader.readAsDataURL(file);
        }
    });

    // 显示弹窗
    function showModal() {
        modal.style.display = 'flex';
        // 自动聚焦到歌单名称输入框
        document.getElementById('playlist-name').focus();
    }

    // 隐藏弹窗
    function hideModal() {
        modal.style.display = 'none';
        // 重置表单
        createPlaylistForm.reset();
        // 重置封面预览
        const img = coverPreview.querySelector('img');
        const removeBtn = coverPreview.querySelector('.cover-remove-btn');
        if (img) coverPreview.removeChild(img);
        if (removeBtn) coverPreview.removeChild(removeBtn);
        coverPreview.classList.remove('has-image');
        window.playlistCoverBase64 = '';
    }

    // 处理点击弹窗外部关闭
    modal.addEventListener('click', function(e) {
        if (e.target === modal) {
            hideModal();
        }
    });

    // 处理ESC键关闭弹窗
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && modal.style.display === 'flex') {
            hideModal();
        }
    });

    // 绑定事件监听器
    if (createPlaylistBtn) createPlaylistBtn.addEventListener('click', showModal);
    if (closeModalBtn) closeModalBtn.addEventListener('click', hideModal);
    if (cancelCreateBtn) cancelCreateBtn.addEventListener('click', hideModal);

    // 处理表单提交
    if (createPlaylistForm) {
        createPlaylistForm.addEventListener('submit', function(e) {
            e.preventDefault();

            const playlistName = document.getElementById('playlist-name').value.trim();
            const playlistDescription = document.getElementById('playlist-description').value.trim();

            // 显示加载状态
            const confirmBtn = document.getElementById('confirm-create-btn');
            const originalText = confirmBtn.innerHTML;
            confirmBtn.disabled = true;
            confirmBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 创建中...';

            // 创建JSON数据
            const data = {
                name: playlistName,
                description: playlistDescription,
                cover_url: window.playlistCoverBase64 || ''
            };

            // 调用API创建歌单
            fetch('/user/create_playlist', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(data)
            })
            .then(response => response.json())
            .then(data => {
                // 恢复按钮状态
                confirmBtn.disabled = false;
                confirmBtn.innerHTML = originalText;

                if (data.message === '歌单创建成功') {
                    // 显示成功提示
                    Toast.success('歌单创建成功！');

                    // 隐藏弹窗
                    hideModal();

                    // 重新加载用户歌单列表
                    if (typeof loadUserPlaylists === 'function') {
                        loadUserPlaylists();
                    } else {
                        // 如果loadUserPlaylists函数不存在，则简单刷新页面
                        location.reload();
                    }
                } else {
                    // 显示错误信息
                    Toast.error(data.message || '创建歌单失败，请稍后重试');
                }
            })
            .catch(error => {
                // 恢复按钮状态
                confirmBtn.disabled = false;
                confirmBtn.innerHTML = originalText;

                console.error('创建歌单请求失败:', error);
            Toast.error('网络错误，请稍后重试');
            });
        });
    }
    function handleResize() {
        if (window.innerWidth > 768) {
            // 桌面端：显示侧边栏，主内容不占满
            sidebar.classList.remove('sidebar-closed');
            mainView.classList.remove('main-view-full');
        } else {
            // 移动端：隐藏侧边栏，主内容占满
            sidebar.classList.add('sidebar-closed');
            mainView.classList.add('main-view-full');
        }
    }

    // 初始化布局
    handleResize();

    // 添加窗口大小变化事件监听
    window.addEventListener('resize', handleResize);
});
