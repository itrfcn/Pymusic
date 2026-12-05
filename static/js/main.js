// 当DOM内容加载完成后执行
document.addEventListener('DOMContentLoaded', () => {
    // 加载用户歌单列表
    loadUserPlaylists();
    
    // 添加歌单项点击事件委托
    document.addEventListener('click', function(e) {
        // 检查是否点击了歌单项链接
        const playlistLink = e.target.closest('.playlist-nav-link');
        if (playlistLink) {
            e.preventDefault();
            const playlistId = playlistLink.getAttribute('data-playlist-id');
            if (playlistId) {
                // 添加高亮样式
                document.querySelectorAll('.sidebar li').forEach(li => li.classList.remove('active'));
                playlistLink.closest('li').classList.add('active');
            }
        }
    });
    
    // 获取用户歌单列表的函数
    function loadUserPlaylists() {
        const playlistsContainer = document.getElementById('user-playlists');
        if (!playlistsContainer) return;
        
        fetch('/user/playlists')
            .then(response => {
                if (!response.ok) {
                    throw new Error('获取歌单失败');
                }
                return response.json();
            })
            .then(data => {
                // 清空加载提示
                playlistsContainer.innerHTML = '';
                
                if (data.playlists && data.playlists.length > 0) {
                    // 渲染歌单列表
                    data.playlists.forEach(playlist => {
                        const li = document.createElement('li');
                        li.className = 'playlist-item';
                        
                        // 检查是否存在有效的cover_url数据
                        let coverElement = '';
                        if (playlist.cover_url && playlist.cover_url.trim()) { // 更宽松的验证，只检查非空和非空白字符串
                            try {

                                let imgSrc = '';
                                const coverUrl = playlist.cover_url;
                                
                                // 更精确的base64图片处理逻辑
                                if (coverUrl.startsWith('data:image')) {
                                    // 已经是完整的Data URL格式
                                    imgSrc = coverUrl;
                                } else if (coverUrl.startsWith('http')) {
                                    // 是网络图片URL
                                    imgSrc = coverUrl;
                                } else {
                                    // 尝试识别为base64字符串并添加适当的前缀
                                    // 标准的base64字符串不应包含空格，且通常由A-Za-z0-9+/=组成
                                    const cleanBase64 = coverUrl.trim();
                                    if (/^[A-Za-z0-9+/=]+$/.test(cleanBase64) && cleanBase64.length > 10) {
                                        // 尝试根据文件头特征判断图片类型
                                        const mimeType = cleanBase64.startsWith('/9j/') ? 'image/jpeg' : 'image/png';
                                        imgSrc = `data:${mimeType};base64,${cleanBase64}`;

                                    } else {
                                        // 不是有效的base64，使用默认图片
                                        imgSrc = '/static/img/placeholder.svg';

                                    }
                                }
                                
                                // 安全地使用封面图，如果加载失败显示默认图标
                                coverElement = `<img src="${window.escapeHtml(imgSrc)}" class="playlist-cover-img" alt="${window.escapeHtml(playlist.name)}" loading="lazy" decoding="async" style="width: 24px; height: 24px; object-fit: cover; border-radius: 4px; margin-right: 8px; display: inline-block !important; vertical-align: middle;" onerror="this.style.display='none'; this.nextElementSibling.style.display='inline-block';" />`;
                            } catch (e) {

                                // 出错时使用默认封面
                                coverElement = `<img src="/static/img/placeholder.svg" class="playlist-cover-img" alt="${window.escapeHtml(playlist.name)}" />`;
                            }
                        } else {
                            // 没有封面URL时使用默认图标
                            
                            coverElement = ''; // 保持为空，这样默认图标会显示
                        }
                        
                        // 构建HTML内容，包含封面图和默认图标（作为后备）
                        li.innerHTML = `
                            <a class="nav-link playlist-nav-link" data-playlist-id="${playlist.id}">
                                ${coverElement}
                                <i class="fa-solid fa-music" ${coverElement ? 'style="display: none;"' : ''}></i>
                                <span class="playlist-name">${window.escapeHtml(playlist.name)}</span>
                                <span class="playlist-count">${playlist.song_count}首</span>
                            </a>
                        `;
                        
                        playlistsContainer.appendChild(li);
                        
                        // 点击歌单导航链接时触发
                        const playlistLink = li.querySelector('.playlist-nav-link');
                        playlistLink.addEventListener('click', function(e) {
                            e.preventDefault();
                            const playlistId = this.getAttribute('data-playlist-id');
                            navigateToPlaylistDetail(playlistId);
                        });
                    });
                } else {
                    // 显示没有歌单的提示
                    const emptyLi = document.createElement('li');
                    emptyLi.className = 'no-playlists';
                    emptyLi.innerHTML = '<span>暂无歌单</span>';
                    playlistsContainer.appendChild(emptyLi);
                }
            })
            .catch(error => {
    
                playlistsContainer.innerHTML = '<li class="error-message">加载失败，请刷新页面重试</li>';
            });
    }
    
    // 安全地暴露给window对象，避免与其他脚本冲突
    if (!window.updateSidebarPlaylist) {
        window.updateSidebarPlaylist = function(playlistId, newName) {
            loadUserPlaylists();
        };
    }
    // 创建音频对象用于播放音乐
    const audio = document.createElement('audio');
    audio.id = 'audio-player';
    document.body.appendChild(audio);
    // 存储当前播放列表，设置为全局变量以便其他模块访问
    window.currentPlaylist = [];
    // 当前播放歌曲的索引
    let currentTrackIndex = 0;
    // 存储歌词数据
    let lyrics = [];
    // 存储翻译歌词数据
    let tlyrics = [];
    // 控制歌词面板是否可见
    let lyricsVisible = false;
    // 标记是否正在拖拽进度条
    let isSeeking = false;
    // 标记是否正在调整音量
    let isAdjustingVolume = false;
    let isAdjustingLyricsVolume = false;
    // 默认封面地址
    const DEFAULT_COVER = '/static/img/placeholder.svg';
    // 当前封面地址（供全屏歌词背景使用）
    let currentCoverUrl = DEFAULT_COVER;
    // 播放模式：list 列表循环 / one 单曲循环 / random 随机播放
    let playMode = 'list';

    // 获取DOM元素
    // 播放/暂停按钮
    const playPauseBtn = document.querySelector('.play-pause-btn');
    // 进度条
    const progressBar = document.querySelector('.progress');
    // 进度条容器
    const progressContainer = document.querySelector('.progress-container');
    // 当前播放时间显示
    const currentTimeEl = document.querySelector('.progress-bar .time:first-child');
    // 总时长显示
    const durationEl = document.querySelector('.progress-bar .time:last-child');
    // 歌曲标题
    const songTitleEl = document.querySelector('.song-details h3');
    // 歌手信息
    const songArtistEl = document.querySelector('.song-details p');
    // 专辑封面图片（播放器底栏）
    const albumArtEl = document.getElementById('player-cover');
    // 底栏封面按钮（点击打开全屏歌词）
    const coverBtn = document.getElementById('cover-btn');
    // 播放模式按钮
    const playModeBtn = document.getElementById('play-mode-btn');
    // 下一首按钮
    const nextBtn = document.querySelector('.control-buttons .fa-forward-step').parentElement;
    // 上一首按钮
    const prevBtn = document.querySelector('.control-buttons .fa-backward-step').parentElement;
    // 音量滑块
    const volumeSlider = document.querySelector('.volume-slider');
    // 音量滑块容器
    const volumeSliderContainer = document.querySelector('.volume-slider-container');
    // 音量按钮
    const volumeBtn = document.querySelector('.volume-control .btn');
    // 获取主内容区域
    const mainContent = document.querySelector('.main-content');
    // 搜索输入框
    const searchInput = document.querySelector('.search-bar input');
    // 播放器选项区域
    const playerOptions = document.querySelector('.player-options');

    // 获取歌词和播放列表切换按钮
    // 歌词切换按钮
    const lyricsToggleBtn = document.querySelector('.btn-lyrics-toggle');
    // 播放列表切换按钮
    const playlistToggleBtn = document.querySelector('.player-options .fa-list').parentElement;

    // 创建全屏沉浸式歌词视图
    const lyricsPanel = document.createElement('div');
    lyricsPanel.className = 'lyrics-overlay hidden';
    lyricsPanel.innerHTML = `
        <div class="lyrics-bg"></div>
        <div class="lyrics-top-actions">
            <button class="btn btn-lyrics-playlist" title="播放列表"><i class="fa-solid fa-list"></i></button>
            <button class="btn btn-close-lyrics" title="收起歌词"><i class="fa-solid fa-chevron-down"></i></button>
        </div>
        <div class="lyrics-overlay-inner">
            <div class="lyrics-left">
                <div class="disc">
                    <img class="disc-img" src="/static/img/placeholder.svg" alt="封面">
                </div>
                <h2 class="lyrics-song-title">暂未选中歌曲</h2>
                <p class="lyrics-song-artist">请选择歌曲</p>
            </div>
            <div class="lyrics-right">
                <ul class="lyrics-lines"></ul>
                <div class="lyrics-empty hidden">
                    <i class="fa-solid fa-music"></i>
                    <p>这首歌还没有歌词</p>
                </div>
            </div>
        </div>
        <button class="btn lyrics-recenter hidden" title="回到当前歌词"><i class="fa-solid fa-location-crosshairs"></i><span>回到当前歌词</span></button>
        <div class="lyrics-player-bar">
            <div class="lpb-buttons">
                <button class="btn lpb-mode" title="列表循环" type="button"><i class="fa-solid fa-repeat"></i></button>
                <button class="btn lpb-prev" title="上一首" type="button"><i class="fa-solid fa-backward-step"></i></button>
                <button class="btn lpb-play" title="播放/暂停" type="button"><i class="fa-solid fa-play"></i></button>
                <button class="btn lpb-next" title="下一首" type="button"><i class="fa-solid fa-forward-step"></i></button>
            </div>
            <div class="lpb-progress">
                <span class="lpb-time lpb-cur">0:00</span>
                <div class="lpb-track"><div class="lpb-fill"></div></div>
                <span class="lpb-time lpb-dur">0:00</span>
            </div>
            <div class="lpb-volume">
                <button class="btn lpb-volume-btn" title="静音" type="button"><i class="fa-solid fa-volume-high"></i></button>
                <div class="lpb-volume-slider"><div class="lpb-volume-fill"></div></div>
            </div>
        </div>
    `;
    // 挂到 body 上，避免受 main-view 布局影响
    document.body.appendChild(lyricsPanel);

    // 歌词页底部控制条的音量控件
    const lpbVolumeBtn = lyricsPanel.querySelector('.lpb-volume-btn');
    const lpbVolumeSlider = lyricsPanel.querySelector('.lpb-volume-slider');
    const lpbVolumeFill = lyricsPanel.querySelector('.lpb-volume-fill');

    // 应用封面：同步底栏封面、全屏歌词唱片与模糊背景
    function applyCover(url) {
        albumArtEl.src = url;
        lyricsPanel.querySelector('.disc-img').src = url;
        lyricsPanel.querySelector('.lyrics-bg').style.backgroundImage = `url("${url}")`;
    }

    // 创建播放列表面板元素
    const playlistPanel = document.createElement('div');
    // 设置播放列表面板类名和初始状态
    playlistPanel.className = 'playlist-panel hidden';
    // 设置播放列表面板HTML内容
    playlistPanel.innerHTML = `
           <div class="playlist-header">
               <span class="playlist-title"><i class="fa-solid fa-list-ul"></i><em>当前播放列表</em></span>
               <button class="btn btn-close-playlist" title="关闭"><i class="fa-solid fa-xmark"></i></button>
           </div>
           <ul class="playlist-lines"></ul>
       `;
    // 挂到 body 上，避免受 .main-view 层叠上下文影响（移动端 .main-view 有 z-index）
    document.body.appendChild(playlistPanel);

    // 导航到歌单详情（避免与playlist_detail.html中的loadPlaylistDetail冲突）
    function navigateToPlaylistDetail(playlistId) {
        // 使用loadPage函数加载歌单详情页面
        loadPage(`playlist_detail`, false); 
        // 确保播放列表详情加载完成后，更新URL
        const url = `/playlist_detail?id=${playlistId}`;
        window.history.pushState({ path: url }, '', url);
    }
    // --- SPA Navigation ---
    // 加载页面函数
    function loadPage(url, pushState = true) {
        // 直接使用index路由格式，确保与Flask路由匹配
        let pageName;
        if (url === '/') {
            pageName = 'discover';
        } else if (url.startsWith('/')) {
            pageName = url.substring(1); // 去掉开头的/
        } else {
            pageName = url;
        }  

        // 构建正确的index URL格式
        const indexUrl = `/index/${pageName}`;

        // 发起fetch请求获取页面内容
        fetch(indexUrl)
            .then(response => {
                // 检查响应是否成功
                if (!response.ok) {
                    throw new Error(`网络请求失败: ${response.status} ${response.statusText}`);
                }
                // 返回响应文本
                return response.text();
            })
            .then(html => {
                // 确保mainContent元素存在
                if (!mainContent) {
                    return;
                }
                
                // 替换主内容区域的内容
                mainContent.innerHTML = html;

                // 执行加载的partial中的脚本
                executeEmbeddedScripts(mainContent);

                // 如果需要更新浏览器历史记录
                if (pushState) {
                    window.history.pushState({ path: url }, '', url);
                }

                // 根据页面URL调用特定页面的初始化函数
                if (pageName === 'my-music') {
                    // 给页面内容一些渲染时间
                    setTimeout(() => {
                        if (window.initMyMusicPage) {
                            window.initMyMusicPage();
                        }
                    }, 100);
                }
                // 为历史页面添加初始化逻辑
                if (pageName === 'history') {
                    setTimeout(() => {
                        if (window.initHistoryPage) {
                            window.initHistoryPage();
                        }
                    }, 100);
                }
            })
            .catch(error => {
                // 处理加载错误
    
                mainContent.innerHTML = `<p>加载内容时出错: ${window.escapeHtml(error.message)}. 请重试。</p>`;
            });
      }

    // 执行动态加载的子页面内容中的<script>标签
    function executeEmbeddedScripts(container) {
        // 清理之前注入的动态脚本以避免重复
        document.querySelectorAll('script[data-dynamic-script="true"]').forEach(s => s.remove());

        // 获取所有脚本标签
        const scripts = container.querySelectorAll('script');
        scripts.forEach(orig => {
            // 创建新的脚本元素
            const newScript = document.createElement('script');
            // 保留原有的属性
            for (const attr of orig.attributes) {
                newScript.setAttribute(attr.name, attr.value);
            }
            // 设置动态脚本标识
            newScript.setAttribute('data-dynamic-script', 'true');

            // 如果是外部脚本
            if (orig.src) {
                newScript.src = orig.src;
                document.body.appendChild(newScript);
                return;
            }

            // 获取脚本内容
            let code = orig.textContent || '';

            // 将DOMContentLoaded包装的代码转换为立即执行函数
            // 匹配: document.addEventListener('DOMContentLoaded', function () { ... });
            const dclPattern1 = /document\.addEventListener\(["']DOMContentLoaded["']\s*,\s*function\s*\(\)\s*\{/;
            const dclPattern2 = /document\.addEventListener\(["']DOMContentLoaded["']\s*,\s*\(\)\s*=>\s*\{/;
            if (dclPattern1.test(code) || dclPattern2.test(code)) {
                code = code
                    .replace(dclPattern1, '(function(){')
                    .replace(dclPattern2, '(function(){')
                    .replace(/\}\);\s*$/, '})();');
            }

            // 设置脚本内容
            newScript.textContent = code;
            // 添加到body中执行
            document.body.appendChild(newScript);
        });
    }
    

    // 简化的导航链接点击事件处理
    const navLinks = document.querySelectorAll('a.nav-link');
    
    navLinks.forEach((link) => {
        link.addEventListener('click', function(event) {
            event.preventDefault();
            const url = this.getAttribute('href');
            
            if (url && url !== '#') {
                // 移除所有活动状态
                document.querySelectorAll('.sidebar .menu ul li').forEach(li => {
                    li.classList.remove('active');
                });
                
                // 添加当前活动状态
                const parentLi = this.closest('li');
                if (parentLi) {
                    parentLi.classList.add('active');
                }
                
                // 调用loadPage函数
                if (typeof loadPage === 'function') {
                    loadPage(url);
                }
            }
        });
    });

    // 暴露到全局，供各页面模块做 SPA 页面跳转（如删除歌单后返回列表页）
    window.loadPage = loadPage;

    // 浏览器后退/前进事件处理
    window.addEventListener('popstate', function (event) {
        // 如果有历史状态则加载对应页面
        if (event.state && event.state.path) {
            loadPage(event.state.path, false);
        } else {
            // 处理初始页面加载情况
            loadPage(location.pathname, false);
        }
    });


    // Helpers: LRC歌词解析和渲染
    // 解析LRC歌词格式
    function parseLRC(text) {
        // 存储解析后的歌词行
        const lines = [];
        // 如果没有歌词文本则返回空数组
        if (!text) return lines;
        // 按行分割歌词文本
        text.split(/\r?\n/).forEach(line => {
            // 匹配时间标签
            const matches = [...line.matchAll(/\[(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?\]/g)];
            // 提取歌词内容（去除时间标签）
            const content = line.replace(/\[.*?\]/g, '').trim();
            // 处理每个时间标签
            matches.forEach(m => {
                // 解析分钟
                const min = parseInt(m[1], 10);
                // 解析秒数
                const sec = parseInt(m[2], 10);
                // 解析毫秒
                const ms = m[3] ? parseInt(m[3].padEnd(3, '0'), 10) : 0;
                // 计算总时间（秒）
                const time = min * 60 + sec + ms / 1000;
                // 添加到歌词行数组
                lines.push({ time, text: content });
            });
        });
        // 按时间排序
        return lines.sort((a, b) => a.time - b.time);
    }

    // 按时间配对歌词和翻译歌词
    function pairLyricsByTime(lrcLines, tlLines) {
        // 存储配对结果
        const paired = [];
        // 翻译歌词索引
        let j = 0;
        // 遍历原始歌词
        for (let i = 0; i < lrcLines.length; i++) {
            const l = lrcLines[i];
            // 初始化翻译歌词匹配项
            let tMatch = null;
            // 查找匹配的翻译歌词
            while (j < tlLines.length && tlLines[j].time <= l.time + 0.5) {
                // 如果时间差在0.5秒内则认为是匹配的
                if (Math.abs(tlLines[j].time - l.time) <= 0.5) {
                    tMatch = tlLines[j];
                    break;
                }
                j++;
            }
            // 添加配对结果
            paired.push({ lrc: l, tlyric: tMatch });
        }
        return paired;
    }

    // 渲染歌词
    function renderLyrics() {
        // 获取歌词行容器
        const ul = lyricsPanel.querySelector('.lyrics-lines');
        // 空态提示元素
        const emptyEl = lyricsPanel.querySelector('.lyrics-empty');
        // 清空现有内容
        ul.innerHTML = '';
        // 重置歌词滚动位移与激活行索引缓存
        lyricsBaseOffset = 0;
        lyricsUserOffset = 0;
        ul.style.transform = 'translateY(0)';
        lyricsPanel.querySelector('.lyrics-recenter').classList.add('hidden');
        lastLyricsIndex = -1;
        // 配对歌词和翻译歌词
        const paired = pairLyricsByTime(lyrics, tlyrics);
        // 无歌词时显示空态
        if (!paired.length) {
            emptyEl.classList.remove('hidden');
            return;
        }
        emptyEl.classList.add('hidden');
        // 遍配对结果渲染每一行
        paired.forEach(({ lrc, tlyric }) => {
            // 创建歌词行元素
            const li = document.createElement('li');
            // 设置类名
            li.className = 'lyrics-line';
            // 设置HTML内容（文本经转义，防XSS）
            li.innerHTML = `
                <div class="lrc">${window.escapeHtml(lrc ? lrc.text : '')}</div>
                <div class="tlyric">${window.escapeHtml(tlyric ? tlyric.text : '')}</div>
            `;
            // 添加到容器中
            ul.appendChild(li);
        });
    }

    // 更新歌词高亮显示（仅在激活行变化时滚动，避免高频抖动）
    let lastLyricsIndex = -1;
    // 歌词滚动：自动跟随基准位移 + 用户滚轮偏移
    let lyricsBaseOffset = 0;
    let lyricsUserOffset = 0;
    // 应用当前滚动位移
    function applyLyricsScroll() {
        const ul = lyricsPanel.querySelector('.lyrics-lines');
        ul.style.transform = `translateY(${-(lyricsBaseOffset + lyricsUserOffset)}px)`;
    }
    function updateLyricsHighlight(currentTime) {
        // 获取歌词行容器
        const ul = lyricsPanel.querySelector('.lyrics-lines');
        // 如果没有歌词行则返回
        if (!ul.children.length) return;
        // 当前激活的歌词索引
        let activeIndex = -1;
        // 查找当前应该高亮的歌词行
        for (let i = 0; i < lyrics.length; i++) {
            if (currentTime >= lyrics[i].time) {
                activeIndex = i;
            } else {
                break;
            }
        }
        // 激活行未变化且未处于手动浏览状态时跳过重复渲染
        if (activeIndex === lastLyricsIndex && lyricsUserOffset === 0) return;
        lastLyricsIndex = activeIndex;
        // 更新所有歌词行的激活状态
        [...ul.children].forEach((li, idx) => {
            li.classList.toggle('active', idx === activeIndex);
        });
        // 自动滚动以保持激活行居中（用户手动浏览时冻结基准，仅高亮不移动视口）
        if (lyricsUserOffset === 0) {
            if (activeIndex >= 0) {
                const activeEl = ul.children[activeIndex];
                const viewport = ul.parentElement; // .lyrics-right
                const target = activeEl.offsetTop - viewport.clientHeight / 2 + activeEl.clientHeight / 2;
                lyricsBaseOffset = Math.max(target, 0);
            } else {
                lyricsBaseOffset = 0;
            }
        }
        applyLyricsScroll();
        // 手动浏览时显示"回到当前歌词"按钮
        lyricsPanel.querySelector('.lyrics-recenter').classList.toggle('hidden', lyricsUserOffset === 0);
    }

    // --- Player Logic ---
    // 防抖函数
    function debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }
    
    // 最近播放的歌曲ID缓存
    let lastPlayedSongId = null;
    let lastSaveTime = 0;
    
    // 保存播放历史（添加防抖处理）
    const debouncedSavePlayHistory = debounce(async function(songId) {
        // 检查是否已登录（通过检查用户信息显示区域）
        const userInfo = document.querySelector('.user-info');
        if (userInfo && userInfo.textContent.includes('登录')) {
            // 未登录，不保存历史记录
            return;
        }
        
        // 如果是同一首歌，限制保存频率为30秒
        const now = Date.now();
        if (songId === lastPlayedSongId && now - lastSaveTime < 30000) {
            
            return;
        }
        
        try {
            const response = await fetch('/user/save_history', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ song_id: songId })
            });
            
            // 更新最后播放信息
            lastPlayedSongId = songId;
            lastSaveTime = now;
            
            // 不处理响应，即使失败也不影响用户体验
        } catch (error) {

            // 静默失败，不提示用户
        }
    }, 1000); // 1秒防抖延迟
    
    // 保存播放历史的公共接口
    function savePlayHistory(songId) {
        debouncedSavePlayHistory(songId);
    }

    // 播放URL备用通道：主通道拿不到可播放地址时（如VIP歌曲自建接口解析失败）自动尝试另一通道
    let currentFallbackUrl = null;
    let fallbackTried = false;

    // 播放指定索引的歌曲
    function playTrack(trackIndex) {
        // 检查索引是否有效
        if (trackIndex < 0 || trackIndex >= window.currentPlaylist.length) {
    
            return;
        }
        // 更新当前播放索引
        currentTrackIndex = trackIndex;
        // 获取当前歌曲
        const track = window.currentPlaylist[currentTrackIndex];
        
        // 防御性检查：确保track.id存在且有效
        if (!track.id || track.id === 0 || track.id === '0' || track.id === undefined || track.id === null) {
    
            // 尝试从data属性获取ID
            const row = document.querySelector(`tr[data-song-id]`);
            if (row && row.dataset.songId) {
                track.id = parseInt(row.dataset.songId);
        
            } else {
                // 播放下一首
        
                nextTrack();
                return;
            }
        }
        
        // 保存播放历史
        savePlayHistory(track.id);
        // 设置歌曲ID到音频元素，供添加到歌单功能使用
        audio.dataset.songId = track.id;

        // 获取歌曲播放URL：
        // 1. track 自带 streamUrl（解析页 Meting 通道）直接使用
        // 2. 否则按后台设置的解析通道（window.DEFAULT_PARSE_CHANNEL）取地址：
        //    meting 模式 → 全站播放地址统一走 Meting 本地代理（VIP歌曲也可解析）
        //    self 模式   → 走自建接口 /music/song/url
        // 3. 主通道拿不到可播放地址时自动尝试另一通道兜底
        const metingUrl = `/music/meting/audio?type=url&id=${encodeURIComponent(track.id)}`;
        const ownUrl = `/music/song/url/${track.id}`;
        const metingMode = window.DEFAULT_PARSE_CHANNEL === 'meting';
        fallbackTried = false;

        // 标记备用通道：当前播放地址对应的另一通道（播放源加载失败时使用）
        const markFallback = (usedUrl) => {
            currentFallbackUrl = usedUrl === metingUrl ? ownUrl : metingUrl;
        };

        const applyTrack = (url) => {
            markFallback(url);
            // 设置音频源
            audio.src = url;
            // 更新歌曲标题
            songTitleEl.textContent = track.name;
            // 更新歌手信息
            const artistText = (track.artists || []).map(a => a.name).join(' / ');
            songArtistEl.textContent = artistText;

            // 获取歌曲封面
            fetch(`/music/song/cover/${track.id}`)
                .then(res => res.json())
                .then(coverData => {
                    // 如果获取封面成功
                    if (coverData.code === 200 && coverData.data && coverData.data.picUrl) {
                        currentCoverUrl = coverData.data.picUrl;
                    } else {
                        // 使用默认封面
                        currentCoverUrl = DEFAULT_COVER;
                    }
                    applyCover(currentCoverUrl);
                })
                .catch(() => {
                    // 出错时使用默认封面
                    currentCoverUrl = DEFAULT_COVER;
                    applyCover(DEFAULT_COVER);
                });

            // 获取歌曲歌词
            fetch(`/music/song/lyric/${track.id}`)
                .then(r => r.json())
                .then(ld => {
                    // 如果获取歌词成功
                    if (ld.code === 200 && ld.data) {
                        // 解析歌词和翻译歌词
                        lyrics = parseLRC(ld.data.lrc);
                        tlyrics = parseLRC(ld.data.tlyric);
                    } else {
                        // 清空歌词
                        lyrics = [];
                        tlyrics = [];
                    }
                    // 渲染歌词
                    renderLyrics();
                })
                .catch(() => {
                    // 出错时清空歌词
                    lyrics = [];
                    tlyrics = [];
                    renderLyrics();
                });
            // 同步全屏歌词视图的歌曲信息
            lyricsPanel.querySelector('.lyrics-song-title').textContent = track.name;
            lyricsPanel.querySelector('.lyrics-song-artist').textContent = artistText || '未知歌手';
            // 播放音频
            audio.play();
            // 更新播放按钮图标
            playPauseBtn.innerHTML = '<i class="fa-solid fa-pause"></i>';
            // 更新正在播放指示器
            updateNowPlayingIndicator(track.id);
        };

        // 用自建接口获取真实播放地址；拿不到时（VIP歌曲等）兜底 Meting 代理
        const tryOwnUrl = () => fetch(ownUrl)
            .then(response => response.json())
            .then(data => {
                if (data.code === 200 && data.data.url) {
                    applyTrack(data.data.url);
                } else if (!fallbackTried) {
                    fallbackTried = true;
                    applyTrack(metingUrl);
                } else {
                    nextTrack();
                }
            })
            .catch(() => {
                if (!fallbackTried) {
                    fallbackTried = true;
                    applyTrack(metingUrl);
                } else {
                    nextTrack();
                }
            });

        if (track.streamUrl) {
            applyTrack(track.streamUrl);
        } else if (metingMode) {
            applyTrack(metingUrl);
        } else {
            tryOwnUrl();
        }
    }

    // 添加防抖变量
    let playTrackDebounceTimer = null;
    
    // 防抖版本的playTrack函数
    const debouncedPlayTrack = function(trackIndex) {
        // 清除之前的定时器
        if (playTrackDebounceTimer) {
            clearTimeout(playTrackDebounceTimer);
        }
        
        // 设置新的定时器，300ms内的重复调用会被合并
        playTrackDebounceTimer = setTimeout(() => {
            playTrack(trackIndex);
        }, 300);
    };
    
    // 暴露到全局，供其他模块调用
    window.playTrack = debouncedPlayTrack;

    // 根据播放模式计算下一个播放索引
    // step: 1 下一首 / -1 上一首
    function nextIndexByMode(step) {
        const len = window.currentPlaylist.length;
        if (!len) return 0;
        if (playMode === 'random' && len > 1) {
            // 随机模式：避免与当前歌曲重复
            let idx = currentTrackIndex;
            while (idx === currentTrackIndex) {
                idx = Math.floor(Math.random() * len);
            }
            return idx;
        }
        return (currentTrackIndex + step + len) % len;
    }

    // 播放下一首
    function nextTrack() {
        // 单曲循环模式下重新播放当前歌曲
        const idx = playMode === 'one' ? currentTrackIndex : nextIndexByMode(1);
        playTrack(idx);
    }

    // 播放上一首
    function prevTrack() {
        const idx = playMode === 'one' ? currentTrackIndex : nextIndexByMode(-1);
        playTrack(idx);
    }

    // 播放模式图标与提示文案
    const PLAY_MODE_META = {
        list: { icon: 'fa-repeat', title: '列表循环', label: '列表循环' },
        one: { icon: 'fa-rotate-right', title: '单曲循环', label: '单曲循环' },
        random: { icon: 'fa-shuffle', title: '随机播放', label: '随机播放' }
    };

    // 切换播放模式（列表循环 → 单曲循环 → 随机播放）
    function cyclePlayMode() {
        const order = ['list', 'one', 'random'];
        playMode = order[(order.indexOf(playMode) + 1) % order.length];
        const meta = PLAY_MODE_META[playMode];
        // 同步底栏与歌词页的模式按钮
        playModeBtn.innerHTML = `<i class="fa-solid ${meta.icon}"></i>`;
        playModeBtn.title = meta.title;
        playModeBtn.classList.toggle('mode-active', playMode !== 'list');
        const lpbModeBtn = lyricsPanel.querySelector('.lpb-mode');
        if (lpbModeBtn) {
            lpbModeBtn.innerHTML = `<i class="fa-solid ${meta.icon}"></i>`;
            lpbModeBtn.title = meta.title;
            lpbModeBtn.classList.toggle('mode-active', playMode !== 'list');
        }
        if (typeof window.showToast === 'function') {
            window.showToast(meta.label);
        }
    }

    // 恢复播放
    function resumePlay() {
        // 直接调用原始函数
        playTrack(currentTrackIndex);
    }

    // 切换播放/暂停状态
    function togglePlayPause() {
        // 如果当前是暂停状态
        if (audio.paused) {
            // 如果已有音频源则播放
            if (audio.src) {
                audio.play();
                playPauseBtn.innerHTML = '<i class="fa-solid fa-pause"></i>';
            } else if (currentPlaylist.length > 0) {
                // 否则播放当前歌曲
                playTrack(currentTrackIndex);
            }
        } else {
            // 暂停播放
            audio.pause();
            playPauseBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
        }
    }

    // 两处进度条共用的渲染与跳转逻辑
    function renderProgressUI(percent, currentTime, duration) {
        const width = `${percent}%`;
        progressBar.style.width = width;
        currentTimeEl.textContent = formatTime(currentTime);
        durationEl.textContent = formatTime(duration);
        const lpbFill = lyricsPanel.querySelector('.lpb-fill');
        if (lpbFill) {
            lpbFill.style.width = width;
            lyricsPanel.querySelector('.lpb-cur').textContent = formatTime(currentTime);
            lyricsPanel.querySelector('.lpb-dur').textContent = formatTime(duration);
        }
    }

    function seekByClientX(clientX, element) {
        if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
        const rect = element.getBoundingClientRect();
        const pos = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
        audio.currentTime = pos * audio.duration;
    }

    // 更新播放进度
    function updateProgress() {
        const { currentTime, duration } = audio;
        if (duration && Number.isFinite(duration)) {
            renderProgressUI((currentTime / duration) * 100, currentTime, duration);
            if (lyricsVisible) updateLyricsHighlight(currentTime);
        }
    }

    // 底栏进度条跳转
    function setProgress(e) {
        seekByClientX(e.clientX, progressContainer);
    }

    // 格式化时间显示（秒转为分:秒格式）
    function formatTime(seconds) {
        const minutes = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${minutes}:${secs < 10 ? '0' : ''}${secs}`;
    }

    // 同步底栏与歌词页的音量显示
    function syncVolumeUI() {
        const volume = audio.muted ? 0 : audio.volume;
        const percent = `${volume * 100}%`;
        if (volumeSlider) volumeSlider.style.width = percent;
        if (lpbVolumeFill) lpbVolumeFill.style.width = percent;
        updateVolumeIcon(volume);
    }

    // 应用音量（两处滑块共用）
    function applyVolume(volume) {
        if (!Number.isFinite(volume)) return;
        const v = Math.min(Math.max(volume, 0), 1);
        audio.volume = v;
        audio.muted = false;
        syncVolumeUI();
    }

    // 底栏音量滑块
    function setVolume(e) {
        const rect = volumeSliderContainer.getBoundingClientRect();
        applyVolume((e.clientX - rect.left) / rect.width);
    }

    // 歌词页音量滑块
    function setLyricsVolume(e) {
        const point = e.touches && e.touches.length ? e.touches[0] : e;
        const rect = lpbVolumeSlider.getBoundingClientRect();
        applyVolume((point.clientX - rect.left) / rect.width);
    }

    // 更新音量图标（底栏 + 歌词页）
    function updateVolumeIcon(volume) {
        let iconClass = 'fa-volume-xmark';
        if (volume > 0.5) {
            iconClass = 'fa-volume-high';
        } else if (volume > 0) {
            iconClass = 'fa-volume-low';
        }
        const html = `<i class="fa-solid ${iconClass}"></i>`;
        if (volumeBtn) volumeBtn.innerHTML = html;
        if (lpbVolumeBtn) lpbVolumeBtn.innerHTML = html;
    }

    // 切换静音状态
    function toggleMute() {
        audio.muted = !audio.muted;
        syncVolumeUI();
    }

    syncVolumeUI();

    // 搜索音乐函数
    async function searchMusic(query) {
        try {
            // 发起搜索请求
            const response = await fetch(`/music/search?name=${encodeURIComponent(query)}&page=0`);
            const data = await response.json();
            // 如果搜索成功
            if (data.code === 200 && data.result && data.result.songs) {
                renderSearchResults(data.result.songs);
            } else {
                mainContent.innerHTML = '<p class="error-message">未能找到任何结果。</p>';
            }
        } catch (error) {
            mainContent.innerHTML = '<p class="error-message">搜索时发生错误。</p>';
        }
    }

    // 渲染搜索结果
    function renderSearchResults(songs) {
        // 清空现有内容
        mainContent.innerHTML = '';
        // 创建歌曲列表
        const trackList = document.createElement('ul');
        trackList.className = 'track-list';

        // 遍历歌曲渲染每一项
        songs.forEach((song, index) => {
            const trackItem = document.createElement('li');
            trackItem.className = 'track-item';
            trackItem.dataset.trackId = song.id;
            trackItem.innerHTML = `
                <div class="track-number">${index + 1}</div>
                <div class="track-info">
                    <div class="track-name">${window.escapeHtml(song.name)}</div>
                    <div class="track-artist">${window.escapeHtml(song.artists ? song.artists.map(a => a.name).join(' / ') : (song.ar ? song.ar.map(a => a.name).join(' / ') : ''))}</div>
                </div>
                <div class="track-duration">${formatTime((song.duration || song.dt) / 1000)}</div>
            `;
            // 添加点击事件
            trackItem.addEventListener('click', () => {
                // 设置当前播放列表
                window.currentPlaylist = songs.map(s => {
                    // 搜索接口的 album 对象可能不带 picUrl，兜底用 Meting 封面代理按歌曲ID取真实封面
                    const coverUrl = (s.album && s.album.picUrl)
                        || (s.al && s.al.picUrl)
                        || (s.id ? `/music/meting/audio?type=pic&id=${encodeURIComponent(s.id)}` : '');
                    return {
                        ...s,
                        // 标准化数据结构
                        album: { ...(s.album || s.al || {}), picUrl: coverUrl },
                        artists: s.artists || s.ar || []
                    };
                });
                // 播放点击的歌曲
                playTrack(index);
            });
            trackList.appendChild(trackItem);
        });

        // 添加到主内容区域
        mainContent.appendChild(trackList);
    }

    // 加载歌单函数
    async function loadPlaylist(playlistId) {
        try {
            // 发起获取歌单请求
            const response = await fetch(`/music/playlist/${playlistId}`);
            const data = await response.json();

            // 如果获取成功
            if (data.code === 200 && data.result && data.result.tracks) {
                // 设置当前播放列表
                window.currentPlaylist = data.result.tracks;
                // 在主视图中渲染播放列表
                renderPlaylistInPanel(currentPlaylist);
                // 自动播放第一首
                playTrack(0);
            } else {
                // 失败处理

            }
        } catch (error) {
            // 出错处理

        }
    }

    // 在面板中渲染播放列表
    function renderPlaylistInPanel(tracks) {
        // 先设置全局播放列表
        window.currentPlaylist = tracks;
        // 创建歌曲列表
        const trackList = document.createElement('ul');
        trackList.className = 'track-list';

        // 遍历歌曲渲染每一项
        window.currentPlaylist.forEach((track, index) => {
            const trackItem = document.createElement('li');
            trackItem.className = 'track-item';
            trackItem.dataset.trackId = track.id;
            trackItem.innerHTML = `
                <div class="track-number">${index + 1}</div>
                <div class="track-info">
                    <div class="track-name">${window.escapeHtml(track.name)}</div>
                    <div class="track-artist">${window.escapeHtml((track.artists || []).map(a => a.name).join(' / '))}</div>
                </div>
                <div class="track-duration">${formatTime((track.duration || track.dt) / 1000)}</div>
            `;
            // 添加点击事件 - 使用防抖版本
            trackItem.addEventListener('click', () => {
                window.playTrack(index);
            });
            trackList.appendChild(trackItem);
        });

        // 清空主内容区域并添加歌曲列表
        mainContent.innerHTML = '';
        mainContent.appendChild(trackList);
    }


    // 更新正在播放指示器
    function updateNowPlayingIndicator(trackId) {
        // 更新主内容区域的播放指示器
        document.querySelectorAll('.track-item').forEach(item => {
            item.classList.remove('playing');
            if (item.dataset.trackId == trackId) {
                item.classList.add('playing');
            }
        });
        // 同时更新侧边栏播放列表面板
        const playlistPanelLines = playlistPanel.querySelectorAll('.playlist-line');
        playlistPanelLines.forEach((item, index) => {
            item.classList.remove('playing');
            if (window.currentPlaylist[index] && window.currentPlaylist[index].id == trackId) {
                item.classList.add('playing');
            }
        });
    }

    // --- Event Listeners ---
    // 播放/暂停按钮事件
    playPauseBtn.addEventListener('click', togglePlayPause);
    // 下一首按钮事件
    nextBtn.addEventListener('click', nextTrack);
    // 上一首按钮事件
    prevBtn.addEventListener('click', prevTrack);
    // 音频时间更新事件
    audio.addEventListener('timeupdate', updateProgress);
    // 音频播放结束事件
    audio.addEventListener('ended', nextTrack);
    // 播放源加载失败：自动尝试备用通道（如 Meting 代理失效换自建接口，反之亦然），都失败才切下一首
    audio.addEventListener('error', () => {
        if (!currentFallbackUrl || fallbackTried || !audio.src) {
            currentFallbackUrl = null;
            nextTrack();
            return;
        }
        fallbackTried = true;
        const fb = currentFallbackUrl;
        currentFallbackUrl = null;
        if (fb.indexOf('/music/song/url/') !== -1) {
            // 备用为自建接口：需先请求真实播放地址
            fetch(fb)
                .then(r => r.json())
                .then(d => {
                    if (d.code === 200 && d.data.url) {
                        audio.src = d.data.url;
                        audio.play();
                    } else {
                        nextTrack();
                    }
                })
                .catch(() => nextTrack());
        } else {
            // 备用为 Meting 本地代理：直接可用
            audio.src = fb;
            audio.play();
        }
    });

    // 进度条交互事件
    progressContainer.addEventListener('click', setProgress);
    progressContainer.addEventListener('mousedown', () => { isSeeking = true; });
    document.addEventListener('mousemove', (e) => { if (isSeeking) setProgress(e); });
    document.addEventListener('mouseup', () => { isSeeking = false; });
    // 音量滑块交互事件
    volumeSliderContainer.addEventListener('click', setVolume);
    volumeSliderContainer.addEventListener('mousedown', () => { isAdjustingVolume = true; });
    document.addEventListener('mousemove', (e) => { if (isAdjustingVolume) setVolume(e); });
    document.addEventListener('mouseup', () => { isAdjustingVolume = false; });
    // 音量按钮事件
    volumeBtn.addEventListener('click', toggleMute);
    // 歌词页音量滑块与静音按钮
    if (lpbVolumeSlider) {
        lpbVolumeSlider.addEventListener('click', setLyricsVolume);
        lpbVolumeSlider.addEventListener('mousedown', () => { isAdjustingLyricsVolume = true; });
        lpbVolumeSlider.addEventListener('touchstart', (e) => {
            isAdjustingLyricsVolume = true;
            setLyricsVolume(e);
        }, { passive: true });
        lpbVolumeSlider.addEventListener('touchmove', (e) => {
            if (isAdjustingLyricsVolume) setLyricsVolume(e);
        }, { passive: true });
        document.addEventListener('mousemove', (e) => { if (isAdjustingLyricsVolume) setLyricsVolume(e); });
        document.addEventListener('mouseup', () => { isAdjustingLyricsVolume = false; });
        document.addEventListener('touchend', () => { isAdjustingLyricsVolume = false; });
    }
    if (lpbVolumeBtn) lpbVolumeBtn.addEventListener('click', toggleMute);
    // 搜索输入框回车事件
    searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            const query = searchInput.value.trim();
            if (query) {
                searchMusic(query);
            }
        }
    });

    // 打开/关闭全屏歌词视图
    function toggleLyricsOverlay(force) {
        lyricsVisible = typeof force === 'boolean' ? force : !lyricsVisible;
        lyricsPanel.classList.toggle('hidden', !lyricsVisible);
        // 供样式判断：歌词页打开时播放列表面板需上移避让底部控制条
        document.body.classList.toggle('lyrics-open', lyricsVisible);
        if (lyricsVisible) {
            // 打开时回到当前歌词位置并立即对齐进度
            lyricsUserOffset = 0;
            lyricsPanel.querySelector('.lyrics-recenter').classList.add('hidden');
            updateLyricsHighlight(audio.currentTime || 0);
        }
    }

    // --- 歌词页：滚轮浏览歌词 ---
    const lyricsViewport = lyricsPanel.querySelector('.lyrics-right');
    const lyricsRecenterBtn = lyricsPanel.querySelector('.lyrics-recenter');
    lyricsViewport.addEventListener('wheel', (e) => {
        const ul = lyricsPanel.querySelector('.lyrics-lines');
        if (!ul.children.length) return;
        e.preventDefault();
        // 上滑（负偏移）可回看之前的歌词，最深到歌词开头；下滑不超过歌词结尾
        const minOffset = -lyricsBaseOffset;
        const maxOffset = Math.max(0, ul.scrollHeight - lyricsViewport.clientHeight - lyricsBaseOffset);
        lyricsUserOffset = Math.min(Math.max(lyricsUserOffset + e.deltaY, minOffset), maxOffset);
        applyLyricsScroll();
        lyricsRecenterBtn.classList.toggle('hidden', lyricsUserOffset === 0);
    }, { passive: false });
    // 回到当前歌词
    lyricsRecenterBtn.addEventListener('click', () => {
        lyricsUserOffset = 0;
        lyricsRecenterBtn.classList.add('hidden');
        // 强制重算基准位移并回到激活行
        lastLyricsIndex = -1;
        updateLyricsHighlight(audio.currentTime || 0);
    });

    // --- 歌词页：底部播放控制条 ---
    lyricsPanel.querySelector('.lpb-prev').addEventListener('click', prevTrack);
    lyricsPanel.querySelector('.lpb-next').addEventListener('click', nextTrack);
    lyricsPanel.querySelector('.lpb-play').addEventListener('click', togglePlayPause);
    lyricsPanel.querySelector('.lpb-mode').addEventListener('click', cyclePlayMode);

    // 歌词页进度条点击/拖动跳转（含触屏）
    const lpbTrack = lyricsPanel.querySelector('.lpb-track');
    let lpbDragging = false;
    function seekFromLpb(e) {
        const point = (e.touches && e.touches.length) ? e.touches[0] : e;
        seekByClientX(point.clientX, lpbTrack);
    }
    lpbTrack.addEventListener('click', seekFromLpb);
    lpbTrack.addEventListener('mousedown', () => { lpbDragging = true; });
    lpbTrack.addEventListener('touchstart', (e) => { lpbDragging = true; seekFromLpb(e); }, { passive: true });
    lpbTrack.addEventListener('touchmove', (e) => { if (lpbDragging) seekFromLpb(e); }, { passive: true });
    document.addEventListener('mousemove', (e) => { if (lpbDragging) seekFromLpb(e); });
    document.addEventListener('mouseup', () => { lpbDragging = false; });
    document.addEventListener('touchend', () => { lpbDragging = false; });

    // 音频播放/暂停事件：同步播放状态（旋转唱片、音浪指示）与歌词页播放按钮
    audio.addEventListener('play', () => {
        document.body.classList.add('playing');
        lyricsPanel.querySelector('.lpb-play').innerHTML = '<i class="fa-solid fa-pause"></i>';
    });
    audio.addEventListener('pause', () => {
        document.body.classList.remove('playing');
        lyricsPanel.querySelector('.lpb-play').innerHTML = '<i class="fa-solid fa-play"></i>';
    });
    audio.addEventListener('emptied', () => document.body.classList.remove('playing'));

    // 歌词切换按钮
    lyricsToggleBtn.addEventListener('click', () => toggleLyricsOverlay());
    // 底栏封面点击同样打开歌词
    coverBtn.addEventListener('click', () => toggleLyricsOverlay(true));
    // 关闭歌词视图按钮（统一走 toggleLyricsOverlay，同步 body.lyrics-open 状态）
    lyricsPanel.querySelector('.btn-close-lyrics').addEventListener('click', () => toggleLyricsOverlay(false));
    // 点击背景空白区域收起
    lyricsPanel.addEventListener('click', (e) => {
        if (e.target === lyricsPanel || e.target.classList.contains('lyrics-bg')) {
            toggleLyricsOverlay(false);
        }
    });
    // ESC 收起歌词视图
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && lyricsVisible) toggleLyricsOverlay(false);
    });

    // 点击歌词行跳转播放进度
    lyricsPanel.querySelector('.lyrics-lines').addEventListener('click', (e) => {
        const li = e.target.closest('.lyrics-line');
        if (!li) return;
        const idx = [...li.parentElement.children].indexOf(li);
        const line = lyrics[idx];
        if (!line || line.time == null) return;
        // 跳转进度并立即对齐高亮
        audio.currentTime = line.time;
        lastLyricsIndex = -1;
        updateLyricsHighlight(line.time);
    });

    // 播放模式切换按钮
    playModeBtn.addEventListener('click', cyclePlayMode);

    // 音频播放/暂停事件：同步播放状态（旋转唱片、音浪指示）
    audio.addEventListener('play', () => document.body.classList.add('playing'));
    audio.addEventListener('pause', () => document.body.classList.remove('playing'));
    audio.addEventListener('emptied', () => document.body.classList.remove('playing'));

    // 播放列表面板开关（底栏按钮与歌词页按钮共用）
    function togglePlaylistPanel() {
        const hidden = playlistPanel.classList.contains('hidden');
        if (hidden) {
            renderPlaylistSidePanel();
        }
        playlistPanel.classList.toggle('hidden');
    }
    playlistToggleBtn.addEventListener('click', togglePlaylistPanel);
    // 歌词页右上角的播放列表按钮
    lyricsPanel.querySelector('.btn-lyrics-playlist').addEventListener('click', togglePlaylistPanel);
    // 关闭播放列表面板按钮事件
    playlistPanel.querySelector('.btn-close-playlist').addEventListener('click', () => {
        playlistPanel.classList.add('hidden');
    });

    // 渲染侧边栏播放列表面板
    function renderPlaylistSidePanel() {
        const ul = playlistPanel.querySelector('.playlist-lines');
        // 更新标题文本（带歌曲数量，图标保持在左侧）
        const titleEl = playlistPanel.querySelector('.playlist-title em');
        const count = window.currentPlaylist.length;
        if (titleEl) {
            titleEl.textContent = count ? `当前播放列表 · ${count} 首` : '当前播放列表';
        }
        ul.innerHTML = '';
        window.currentPlaylist.forEach((track, index) => {
            const li = document.createElement('li');
            li.className = 'playlist-line';
            // 封面地址：优先 album.picUrl，兼容 pic/cover/cover_url 字段
            const coverUrl = (track.album && track.album.picUrl) || track.picUrl || track.cover || track.cover_url || '';
            const coverHtml = coverUrl
                ? `<img class="cover" src="${window.escapeHtml(coverUrl)}" alt="" loading="lazy">`
                : `<span class="cover cover-placeholder"><i class="fa-solid fa-music"></i></span>`;
            li.innerHTML = `
                <span class="idx">${index + 1}</span>
                ${coverHtml}
                <span class="meta">
                    <span class="name">${window.escapeHtml(track.name)}</span>
                    <span class="artist">${window.escapeHtml((track.artists || []).map(a => a.name).join(' / '))}</span>
                </span>
                <i class="fa-solid fa-volume-high indicator"></i>
            `;
            // 如果是当前播放歌曲则添加playing类
            if (index === currentTrackIndex) li.classList.add('playing');
            // 添加点击事件 - 使用防抖版本
            li.addEventListener('click', () => window.playTrack(index));
            ul.appendChild(li);
        });
    }

    // 搜索防抖处理
    let searchDebounceTimer = null;
    searchInput.addEventListener('input', () => {
        const query = searchInput.value.trim();
        clearTimeout(searchDebounceTimer);
        if (!query) return;
        // 300ms防抖延迟
        searchDebounceTimer = setTimeout(() => searchMusic(query), 300);
    });

    // 添加播放器动画效果和响应式行为
    function addPlayerAnimations() {
        // 检测是否为移动设备
        const isMobile = window.innerWidth <= 480;
        
        // 为桌面设备添加悬停效果
        if (!isMobile) {
            // 进度条悬停效果
            progressContainer.addEventListener('mouseenter', function() {
                this.style.height = '8px';
            });

            progressContainer.addEventListener('mouseleave', function() {
                if (!isSeeking) {
                    this.style.height = '6px';
                }
            });

            // 音量控制悬停效果
            if (volumeSliderContainer) {
                volumeSliderContainer.addEventListener('mouseenter', function() {
                    this.style.height = '8px';
                });

                volumeSliderContainer.addEventListener('mouseleave', function() {
                    if (!isAdjustingVolume) {
                        this.style.height = '6px';
                    }
                });
            }
        }
        
        // 为移动设备添加触摸优化
        if (isMobile) {
            // 为进度条添加触摸支持
            progressContainer.addEventListener('touchstart', function() {
                isSeeking = true;
            });
            
            progressContainer.addEventListener('touchend', function() {
                isSeeking = false;
            });
            
            // 为音量控制添加触摸支持
            if (volumeSliderContainer) {
                volumeSliderContainer.addEventListener('touchstart', function() {
                    isAdjustingVolume = true;
                });
                
                volumeSliderContainer.addEventListener('touchend', function() {
                    isAdjustingVolume = false;
                });
            }
        }
        
        // 响应窗口大小变化
        window.addEventListener('resize', function() {
            // 根据当前窗口大小重新设置播放器样式
            updatePlayerLayout();
        });
    }
    
    // 更新播放器布局以适应不同屏幕尺寸
    function updatePlayerLayout() {
        const width = window.innerWidth;
        
        // 这里可以根据需要添加更多的响应式布局调整
        // 比如根据屏幕宽度调整元素大小、位置等
    }

    // 新增函数：从歌单播放歌曲
    window.playTrackFromPlaylist = function playTrackFromPlaylist(tracks, trackIndex) {
        // 设置当前播放列表
        window.currentPlaylist = tracks.map(track => {
            // 封面地址兼容各来源：album/al 对象（网易云格式）、自建歌单的 cover_url 字符串
            const coverUrl = (track.album && typeof track.album === 'object' && track.album.picUrl)
                || (track.al && track.al.picUrl)
                || track.picUrl || track.cover || track.cover_url || '';
            return {
                ...track,
                // 标准化数据结构
                id: track.id || track.song_id || track.songid || track.idx || 0, // 确保id字段存在
                album: { picUrl: coverUrl },
                artists: track.artists || track.ar || (track.artist ? [{ name: track.artist }] : []) // 处理artist字符串格式
            };
        });

        // 调用window.playTrack（防抖版本）以避免重复请求
        window.playTrack(trackIndex);

        // 更新播放列表面板
        renderPlaylistSidePanel();
    };

    // 歌单列表渲染函数
    window.renderPlaylist = function renderPlaylist(tracks) {
        // 优先查找wy-music-parser容器中的结果区域
        const resultContainer = document.querySelector('.wy-music-parser .result-container');
        // 如果找不到，再使用主内容区域作为后备
        const fallbackContainer = document.querySelector('.main-content');
        const container = resultContainer || fallbackContainer;
        
        if (!container) return;
        container.innerHTML = '';

        // 使用wy-music-parser容器内的样式隔离
        const trackListContainer = document.createElement('div');
        trackListContainer.className = 'wy-playlist-result';
        
        const trackList = document.createElement('div');
        trackList.className = 'tracks-container';
        
        const table = document.createElement('table');
        table.className = 'tracks-table';
        
        // 创建表头
        const thead = document.createElement('thead');
        thead.innerHTML = `
            <tr>
                <th class="col-index">序号</th>
                <th class="col-title">歌曲名</th>
                <th class="col-artist">歌手</th>
                <th class="col-album">专辑</th>
            </tr>
        `;
        table.appendChild(thead);
        
        // 创建表格主体
        const tbody = document.createElement('tbody');
        
        tracks.forEach((track, index) => {
            const row = document.createElement('tr');
            row.dataset.trackId = track.id;
            
            // 获取艺术家和专辑信息
            const artistNames = (track.artists || []).map(a => a.name || '未知艺术家').join(' / ');
            const albumName = (track.album && track.album.name) ? track.album.name : '未知专辑';
            
            row.innerHTML = `
                <td class="col-index">
                    <button class="track-play-button" title="播放">
                        <i class="fa-solid fa-play"></i>
                    </button>
                    <span>${index + 1}</span>
                </td>
                <td class="col-title">${window.escapeHtml(track.name || '未知歌曲')}</td>
                <td class="col-artist">${window.escapeHtml(artistNames)}</td>
                <td class="col-album">${window.escapeHtml(albumName)}</td>
            `;
            
            // 添加播放按钮点击事件
            const playBtn = row.querySelector('.track-play-button');
            if (playBtn) {
                playBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (typeof window.playTrack === 'function') {
                        window.playTrack(index);
                    }
                });
            }
            
            // 添加整行点击事件
            row.addEventListener('click', () => {
                if (typeof window.playTrack === 'function') {
                    window.playTrack(index);
                }
            });
            
            tbody.appendChild(row);
        });
        
        table.appendChild(tbody);
        trackList.appendChild(table);
        trackListContainer.appendChild(trackList);
        container.appendChild(trackListContainer);
    };

    // --- Initialization ---
    // 添加播放器动画
    addPlayerAnimations();
    // 初始渲染一次歌词区，让全屏歌词在未播放时也显示空态
    renderLyrics();
});
