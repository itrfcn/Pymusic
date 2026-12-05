/* 脚本来源：templates/partials/discover.html */
// 当文档加载完成后执行
function initDiscoverPage() {
    // 数据管理对象 - 集中存储应用状态
    const dataStore = {
        allPlaylists: [],      // 所有歌单数据
        allCategories: new Set(), // 所有分类集合
        displayedPlaylists: [],  // 当前显示的歌单
        isLoading: false,       // 主加载状态
    };

    // DOM元素缓存 - 避免重复DOM查询
    const elements = {
        categoryContainer: document.querySelector('.music-categories'),
        playlistContainer: document.getElementById('hot-playlists'),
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

    // API请求工具函数 - 封装fetch请求逻辑
    async function fetchData(url, options = {}, retries = 3) {
        // 内部递归函数处理重试逻辑
        async function fetchWithRetry(currentAttempt) {
            // fetch 本身不支持 timeout 选项，需用 AbortController 实现真正的 10 秒超时
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 10000);
            try {
                const response = await fetch(url, {
                    ...options,
                    signal: controller.signal,
                    headers: {
                        'Content-Type': 'application/json',
                        ...options.headers
                    }
                });

                if (!response.ok) {
                    throw new Error(`HTTP错误: ${response.status}`);
                }
                return await response.json();
            } catch (error) {
                if (currentAttempt < retries) {
                    const delay = 1000 * Math.pow(2, currentAttempt);
                    await new Promise(resolve => setTimeout(resolve, delay));
                    return fetchWithRetry(currentAttempt + 1);
                }
                throw error;
            } finally {
                clearTimeout(timer);
            }
        }

        // 从第0次尝试开始
        return fetchWithRetry(0);
    }

    // 处理歌单数据 - 同时提取分类和处理歌单信息
    function processPlaylistData(data) {
        if (!data || !data.playlists) {
            showCategoryError();
            showError('加载歌单失败，请稍后重试。', true);
            return false;
        }

        // 提取分类信息
        const categoriesSet = new Set();
        data.playlists.forEach(playlist => {
            if (playlist.tags && playlist.tags.length > 0) {
                categoriesSet.add(playlist.tags[0]);
            }
        });

        // 转换为分类数组格式
        const categories = Array.from(categoriesSet).map(id => ({
            id: id,
            name: id
        }));

        // 更新分类数据到数据存储
        categories.forEach(category => {
            dataStore.allCategories.add(category.id);
        });

        // 生成分类标签DOM
        generateCategoryTags(categories);

        // 处理歌单数据
        dataStore.allPlaylists = data.playlists.map(playlist => ({
            id: playlist.id,
            name: playlist.name,
            cover: playlist.coverImgUrl || `/static/img/placeholder.svg`,
            playCount: playlist.playCount || 0,
            creator: playlist.creator ? playlist.creator.nickname : '未知创作者',
            tags: playlist.tags || [],
            songCount: playlist.trackCount || 0,
            songs: []
        }));

        // 设置显示的歌单为所有歌单
        dataStore.displayedPlaylists = [...dataStore.allPlaylists];

        // 渲染歌单列表
        renderPlaylists(dataStore.displayedPlaylists);

        return true;
    }

    // 加载管理员自定义的首页轮播图并初始化轮播
    async function fetchHomeBanners() {
        const carousel = document.getElementById('banner-carousel');
        const track = document.getElementById('carousel-track');
        const indicatorsBox = document.getElementById('carousel-indicators');
        if (!carousel || !track || !indicatorsBox) return;
        try {
            const data = await fetchData('/music/home_banners');
            const items = data && data.banners ? data.banners : [];
            if (!items.length) { carousel.style.display = 'none'; return; }

            track.innerHTML = items.map(function (b, i) {
                const slide = '<div class="carousel-slide' + (i === 0 ? ' active' : '') + '" style="background-image: url(\'' + window.escapeHtml(b.image_url) + '\')">' +
                    '<div class="slide-content">' +
                    '<h2>' + window.escapeHtml(b.title) + '</h2>' +
                    (b.description ? '<p>' + window.escapeHtml(b.description) + '</p>' : '') +
                    '</div></div>';
                return b.link_url
                    ? '<a href="' + window.escapeHtml(b.link_url) + '" target="_blank" rel="noopener" style="display:contents">' + slide + '</a>'
                    : slide;
            }).join('');
            indicatorsBox.innerHTML = items.map(function (_, i) {
                return '<span class="indicator' + (i === 0 ? ' active' : '') + '" data-index="' + i + '"></span>';
            }).join('');
            carousel.style.display = 'block';
            initCarousel();
        } catch (e) {
            carousel.style.display = 'none';
        }
    }

    // 加载管理员自定义的首页推荐歌单
    async function fetchHomeRecommendations() {
        const section = document.getElementById('home-recommend');
        const list = document.getElementById('recommend-list');
        if (!section || !list) return;
        try {
            const data = await fetchData('/music/home_playlists');
            const items = data && data.playlists ? data.playlists : [];
            if (!items.length) { section.style.display = 'none'; return; }
            list.innerHTML = items.map(function (p) {
                const cover = p.cover_url || '/static/img/placeholder.svg';
                return '<div class="recommend-card" data-nid="' + window.escapeHtml(p.netease_id) + '">' +
                    '<span class="recommend-badge">编辑推荐</span>' +
                    '<img src="' + window.escapeHtml(cover) + '" alt="' + window.escapeHtml(p.name) + '" loading="lazy">' +
                    '<div class="recommend-body">' +
                    '<div class="recommend-name">' + window.escapeHtml(p.name) + '</div>' +
                    (p.description ? '<div class="recommend-desc">' + window.escapeHtml(p.description) + '</div>' : '') +
                    '</div></div>';
            }).join('');
            list.querySelectorAll('.recommend-card').forEach(function (card) {
                card.addEventListener('click', function () {
                    showPlaylistDetail(card.dataset.nid);
                });
            });
            section.style.display = 'block';
        } catch (e) {
            section.style.display = 'none';
        }
    }

    // 获取热门歌单数据 - 从API获取并同时处理分类和歌单数据
    async function fetchHotPlaylists() {
        // 防止重复加载
        if (dataStore.isLoading) return;

        // 更新加载状态
        dataStore.isLoading = true;
        showLoading();

        try {
            // 请求热门歌单数据
            const data = await fetchData('/music/hot_playlists');
            processPlaylistData(data);
        } catch (error) {
            showCategoryError();
            showError('加载歌单失败，请稍后重试。', true);
        } finally {
            // 无论成功失败都更新加载状态
            dataStore.isLoading = false;
        }
    }

    // 显示分类加载错误
    function showCategoryError() {
        // 清空容器并显示错误信息
        elements.categoryContainer.innerHTML = `
            <div class="category-error">
                加载分类失败
                <button class="retry-button" id="retry-categories">重试</button>
            </div>
        `;

        // 添加重试事件监听
        const retryBtn = document.getElementById('retry-categories');
        if (retryBtn) {
            retryBtn.addEventListener('click', () => {
                elements.categoryContainer.innerHTML = '<div class="category-loading">加载分类中...</div>';
                fetchHotPlaylists();
            });
        }
    }

    // 显示歌单加载错误
    function showError(message, showRetry = false) {
        // 构建错误信息HTML
        let errorHtml = `<p class="error-message">${window.escapeHtml(message)}</p>`;
        if (showRetry) {
            errorHtml += '<button class="retry-button" id="retry-playlists">重试</button>';
        }

        // 更新容器内容
        elements.playlistContainer.innerHTML = errorHtml;

        // 添加重试事件监听
        const retryBtn = document.getElementById('retry-playlists');
        if (retryBtn) {
            retryBtn.addEventListener('click', fetchHotPlaylists);
        }
    }

    // 生成分类标签 - 创建并渲染分类标签DOM元素
    function generateCategoryTags(categories) {
        // 清空容器
        elements.categoryContainer.innerHTML = '';

        // 添加"全部"分类
        const allCategory = document.createElement('span');
        allCategory.className = 'category active';
        allCategory.dataset.category = 'all';
        allCategory.textContent = '全部';
        elements.categoryContainer.appendChild(allCategory);

        // 添加从接口获取的分类
        categories.forEach(category => {
            // 跳过重复的"all"分类
            if (category.id === 'all') return;

            // 创建分类元素
            const categoryElement = document.createElement('span');
            categoryElement.className = 'category';
            categoryElement.dataset.category = category.id;
            categoryElement.textContent = category.name || category.id;

            // 添加到容器
            elements.categoryContainer.appendChild(categoryElement);
        });

        // 为所有分类添加点击事件
        attachCategoryEvents();
    }

    // 为分类标签添加点击事件
    function attachCategoryEvents() {
        // 获取所有分类标签
        const categories = elements.categoryContainer.querySelectorAll('.category');

        // 遍历添加事件监听
        categories.forEach(cat => {
            cat.addEventListener('click', function () {
                // 防止重复点击
                if (this.classList.contains('active')) return;

                // 更新活跃状态
                categories.forEach(c => c.classList.remove('active'));
                this.classList.add('active');

                // 筛选对应分类的歌单
                const category = this.dataset.category;
                filterPlaylistsByCategory(category);
            });
        });
    }

    // 根据分类筛选歌单
    function filterPlaylistsByCategory(category) {
        // 显示加载状态
        showLoading();

        // 使用setTimeout模拟筛选延迟，提升感知性能
        setTimeout(() => {
            // 根据选择的分类筛选歌单
            if (category === 'all') {
                dataStore.displayedPlaylists = [...dataStore.allPlaylists];
            } else {
                // 根据歌单的tags第一个元素进行筛选
                dataStore.displayedPlaylists = dataStore.allPlaylists.filter(
                    playlist => playlist.tags && playlist.tags.length > 0 && 
                              playlist.tags[0] === category
                );
            }

            // 渲染筛选后的歌单
            renderPlaylists(dataStore.displayedPlaylists);
        }, 200);
    }

    // 格式化播放次数 - 将数字格式化为易读的形式
    function formatPlayCount(count) {
        // 确保输入是数字类型
        if (typeof count !== 'number') count = parseInt(count) || 0;

        // 根据数量级格式化
        if (count >= 10000000) {
            return (count / 10000000).toFixed(1) + '千万';
        } else if (count >= 10000) {
            return (count / 10000).toFixed(1) + '万';
        }
        return count.toString();
    }

    // 显示加载状态
    function showLoading() {
        elements.playlistContainer.innerHTML = `
            <div class="loading">
                加载中
                <div class="spinner"></div>
            </div>
        `;
    }

    // 渲染歌单列表
    function renderPlaylists(playlists) {
        // 清空容器
        elements.playlistContainer.innerHTML = '';

        // 处理空状态
        if (playlists.length === 0) {
            elements.playlistContainer.innerHTML = '<p class="no-results">没有找到符合条件的歌单</p>';
            return;
        }

        // 遍历渲染每个歌单
        playlists.forEach(playlist => {
            // 创建歌单卡片
            const card = document.createElement('div');
            card.className = 'playlist-card';
            card.dataset.id = playlist.id;

            // 设置卡片内容
            card.innerHTML = `
                <img src="${window.escapeHtml(playlist.cover)}" alt="${window.escapeHtml(playlist.name)}" class="playlist-cover" loading="lazy">
                <div class="playlist-info">
                    <div class="playlist-name">${window.escapeHtml(playlist.name)}</div>
                    <div class="playlist-meta">
                        <span class="creator">${window.escapeHtml(playlist.creator)}</span>
                        <span class="play-count">${formatPlayCount(playlist.playCount)}</span>
                    </div>
                </div>
            `;

            // 添加点击事件，查看歌单详情
            card.addEventListener('click', () => {
                showPlaylistDetail(playlist.id);
            });

            // 添加到容器
            elements.playlistContainer.appendChild(card);
        });
    }

    // 轮播图功能初始化（DOM 由 fetchHomeBanners 动态渲染）
    function initCarousel() {
        const carousel = document.querySelector('.banner-carousel');
        if (!carousel) return;

        // SPA 切页会重复执行脚本：清掉旧定时器和旧事件，避免多重轮播
        if (carousel.dataset.slideTimer) clearInterval(parseInt(carousel.dataset.slideTimer, 10));

        // clone 交互元素以彻底解绑旧监听（slides 由 fetchHomeBanners 重建，无需 clone）
        ['carousel-control prev', 'carousel-control next'].forEach(function (sel) {
            const el = carousel.querySelector('.' + sel.split(' ').join('.'));
            if (el) el.replaceWith(el.cloneNode(true));
        });
        carousel.querySelectorAll('.indicator').forEach(function (ind) { ind.replaceWith(ind.cloneNode(true)); });

        const slides = carousel.querySelectorAll('.carousel-slide');
        const indicators = carousel.querySelectorAll('.indicator');
        const prevBtn = carousel.querySelector('.carousel-control.prev');
        const nextBtn = carousel.querySelector('.carousel-control.next');
        if (!slides.length || !prevBtn || !nextBtn) return;

        let currentSlide = 0;
        let slideInterval = null;

        function stopSlide() {
            if (slideInterval) clearInterval(slideInterval);
            slideInterval = null;
        }
        function startSlide() {
            if (slides.length < 2) return;
            stopSlide();
            slideInterval = setInterval(function () {
                currentSlide = (currentSlide + 1) % slides.length;
                goToSlide(currentSlide);
            }, 5000);
            carousel.dataset.slideTimer = String(slideInterval);
        }
        function goToSlide(index) {
            slides.forEach(s => s.classList.remove('active'));
            indicators.forEach(ind => ind.classList.remove('active'));
            if (slides[index]) slides[index].classList.add('active');
            if (indicators[index]) indicators[index].classList.add('active');
            currentSlide = index;
        }

        prevBtn.addEventListener('click', function () {
            stopSlide();
            goToSlide((currentSlide - 1 + slides.length) % slides.length);
            startSlide();
        });
        nextBtn.addEventListener('click', function () {
            stopSlide();
            goToSlide((currentSlide + 1) % slides.length);
            startSlide();
        });
        indicators.forEach(function (indicator) {
            indicator.addEventListener('click', function () {
                stopSlide();
                goToSlide(parseInt(indicator.dataset.index, 10));
                startSlide();
            });
        });
        carousel.addEventListener('mouseenter', stopSlide);
        carousel.addEventListener('mouseleave', startSlide);
        startSlide();
    }

    // 歌单详情弹窗功能初始化
    function initModal() {
        // 关闭按钮点击事件
        elements.closeModal.addEventListener('click', () => {
            elements.modal.classList.remove('active');
        });

        // 点击弹窗外部关闭
        elements.modal.addEventListener('click', (e) => {
            if (e.target === elements.modal) {
                elements.modal.classList.remove('active');
            }
        });

        // 键盘ESC键关闭
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && elements.modal.classList.contains('active')) {
                elements.modal.classList.remove('active');
            }
        });
    }

    // 显示歌单详情
    async function showPlaylistDetail(playlistId) {
        // 查找歌单数据；推荐歌单不在热门列表里，用临时对象兜底（歌曲列表仍走 API）
        let playlist = dataStore.allPlaylists.find(p => p.id == playlistId);
        if (!playlist) {
            const card = document.querySelector('.recommend-card[data-nid="' + playlistId + '"]');
            playlist = {
                id: playlistId,
                name: card ? card.querySelector('.recommend-name').textContent : '推荐歌单',
                cover: card ? card.querySelector('img').src : '',
                creator: '编辑推荐',
                playCount: 0,
                songCount: 0,
                songs: []
            };
        }

        // 更新弹窗基础信息
        elements.modalTitle.textContent = `歌单详情 - ${playlist.name}`;
        elements.detailCover.src = playlist.cover;
        elements.detailCover.alt = playlist.name;
        elements.detailName.textContent = playlist.name;
        elements.detailCreator.textContent = playlist.creator;
        elements.detailPlaycount.textContent = formatPlayCount(playlist.playCount);
        elements.detailSongcount.textContent = playlist.songCount;

        // 清空歌曲列表并显示加载状态
        elements.songList.innerHTML = '<div class="loading">加载歌曲列表中...</div>';

        try {
            // 先检查缓存的歌曲数据
            if (playlist.songs && playlist.songs.length > 0) {
                renderSongs(playlist.songs);
            } else {
                // 通过API获取歌曲列表
                const data = await fetchData(`/music/playlist/${playlistId}`);

                if (data && data.result && data.result.tracks) {
                    // 缓存歌曲数据
                    playlist.songs = data.result.tracks;
                    renderSongs(data.result.tracks);
                } else {
                    elements.songList.innerHTML = '<div class="error">加载歌曲列表失败</div>';
                }
            }
        } catch (error) {
            // 错误处理和重试机制
            elements.songList.innerHTML = `
                <div class="error">
                    加载歌曲列表出错
                    <button class="retry-button" onclick="showPlaylistDetail(${playlistId})">重试</button>
                </div>
            `;
        }

        // 显示弹窗
        elements.modal.classList.add('active');
    }

    // 渲染歌曲列表
    function renderSongs(tracks) {
        // 清空歌曲列表
        elements.songList.innerHTML = '';

        // 遍历渲染每首歌曲
        tracks.forEach((song, index) => {
            // 格式化时长（毫秒转换为分:秒）
            const durationMs = song.duration;
            const minutes = Math.floor(durationMs / 60000);
            const seconds = Math.floor((durationMs % 60000) / 1000);
            const formattedDuration = `${minutes}:${seconds.toString().padStart(2, '0')}`;

            // 获取艺术家名称，处理可能的空值
            const artists = song.artists ? 
                song.artists.map(artist => artist.name).join('/') : 
                '未知艺术家';

            // 创建歌曲项
            const li = document.createElement('li');
            li.dataset.songId = song.id;
            li.dataset.playlistId = song.al ? song.al.id : '';
            li.className = 'song-item';

            // 设置歌曲项内容
            li.innerHTML = `
                <div class="song-index">${index + 1}</div>
                <div class="song-info">
                    <div class="song-name">${window.escapeHtml(song.name)}</div>
                    <div class="song-artist">${window.escapeHtml(artists)}</div>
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
                            picUrl: normalized.al.picUrl || normalized.al.pic || '/static/img/placeholder.svg'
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
                    }
                }

                // 方案3: 直接尝试播放单个歌曲（不依赖完整播放列表）
                if (typeof window.playSingleTrack === 'function') {
                    try {

                        window.playSingleTrack(song);

                        updateUIFeedback(element, true);
                        return true;
                    } catch (error) {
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
            elements.songList.appendChild(li);
        });
    }

    // 暴露showPlaylistDetail方法给全局，用于重试按钮调用
    window.showPlaylistDetail = showPlaylistDetail;

    // 初始化流程
    function init() {
        // 显示初始加载状态
        showLoading();

        // 只加载一次热门歌单数据，同时处理分类和歌单信息
        fetchHotPlaylists();

        // 加载管理员自定义的首页推荐歌单
        fetchHomeRecommendations();

        // 轮播图/推荐歌单由后台配置，异步加载后再初始化（initCarousel 在 fetchHomeBanners 内调用）
        fetchHomeBanners();

        // 初始化其他功能模块
        initModal();
    }

    // 启动应用
    init();
}

// 兼容 SPA 动态注入：脚本被 fetch 注入时 DOMContentLoaded 已经触发过，需要立即执行
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDiscoverPage);
} else {
    initDiscoverPage();
}
