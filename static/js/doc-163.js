/* 脚本来源：templates/partials/doc-163.html */
// 全局下载工具函数：不伪造 Content-Type（会触发 CORS 预检），按真实类型命名
function downloadMusicFile(url, songName) {
    if (!url) return;

    if (url.startsWith('http:') && window.location.protocol === 'https:') {
        url = url.replace('http:', 'https:');
    }

    fetch(url, { method: 'GET', mode: 'cors', credentials: 'omit' })
        .then(response => {
            if (!response.ok) throw new Error('下载失败');

            const contentType = (response.headers.get('Content-Type') || '').toLowerCase();
            const ext = contentType.includes('flac') ? 'flac'
                : contentType.includes('mpeg') || contentType.includes('mp3') ? 'mp3'
                : contentType.includes('mp4') || contentType.includes('m4a') ? 'm4a'
                : contentType.includes('ogg') ? 'ogg' : 'audio';
            const mime = contentType.split(';')[0] || 'application/octet-stream';
            const safeName = (songName || '未知歌曲').replace(/[\\/:*?"<>|]/g, '_');
            const fileName = `${safeName}.${ext}`;

            return response.blob().then(blob => {
                const blobUrl = URL.createObjectURL(new Blob([blob], { type: mime }));
                const link = document.createElement('a');
                link.href = blobUrl;
                link.download = fileName;
                link.style.display = 'none';
                document.body.appendChild(link);
                link.click();
                setTimeout(() => {
                    document.body.removeChild(link);
                    URL.revokeObjectURL(blobUrl);
                }, 200);
            });
        })
        .catch(error => {
            console.error('下载错误：', error);
            if (typeof showToast === 'function') showToast('下载失败，请稍后重试', 'error');
        });
}
// 全局页面对象：存储所有状态和功能
window.myMusicPage = {
    currentMethod: 'link',   // 默认解析方式：歌曲解析
    currentChannel: 'self',  // 解析通道：self（自建接口） / meting
    currentTracks: [],       // 存储当前歌单的歌曲列表，用于播放

    // 页面初始化函数
    init: function() {
        // 1. 解析方式切换：改用 document 级事件委托（见文件末尾 bindMethodTabs），
        //    这样即使标签被 SPA 重新渲染、或本脚本重复注入，切换仍然有效。

        // 解析通道与默认方式由管理员后台统一设置，用户不可自行切换
        const prefChannel = window.DEFAULT_PARSE_CHANNEL || 'self';
        const prefMethod = window.DEFAULT_PARSE_METHOD || 'link';
        window.myMusicPage.currentChannel = (prefChannel === 'meting') ? 'meting' : 'self';
        window.myMusicPage.currentMethod = (prefMethod === 'playlist') ? 'playlist' : 'link';
        document.querySelectorAll('.wy-music-parser .method-tab').forEach(function (t) {
            t.classList.toggle('active', t.dataset.method === window.myMusicPage.currentMethod);
        });

    // 初始化时根据默认解析方式设置下拉框显示状态
    const qualitySelect = document.getElementById('qualitySelect');
    if (qualitySelect) {
        qualitySelect.style.display = window.myMusicPage.currentMethod === 'playlist' ? 'none' : 'block';
    }

    // 2. 解析按钮点击事件：触发解析函数
    const parseButton = document.getElementById('parseButton');
    if (parseButton) parseButton.onclick = window.myMusicPage.parseMusic;

    // 3. 输入框回车事件：按Enter键也能触发解析
    const musicInput = document.getElementById('musicInput');
    if (musicInput) {
        musicInput.placeholder = window.myMusicPage.currentMethod === 'playlist'
            ? '请输入歌单链接或ID' : '请输入网易云音乐链接或ID';
        musicInput.onkeypress = function(e) {
            if (e.key === 'Enter') window.myMusicPage.parseMusic();
        };
    }
},

    /**
     * 主要解析函数：统一入口，处理输入内容并分发解析任务
     */
    parseMusic: async function() {
        // 获取输入框内容并去除首尾空格
        const input = document.getElementById('musicInput').value.trim();
        // 输入为空时提示错误
        if (!input) {
            window.myMusicPage.showError('请输入有效的内容');
            return;
        }

        // 重置UI并显示加载状态
        window.myMusicPage.resetUI();
        window.myMusicPage.showLoading();

        // 解析输入内容，识别是歌曲/歌单/专辑ID或链接
        const parsedContent = window.myMusicPage.parseInputContent(input);

        try {
            // Meting 通道：歌曲/歌单都走 /music/meting
            if (window.myMusicPage.currentChannel === 'meting') {
                await window.myMusicPage.parseWithMeting(
                    parsedContent.status === 'success' ? parsedContent.id : input
                );
                return;
            }
            // 自建通道：按解析方式分发
            if (window.myMusicPage.currentMethod === 'link') {
                await window.myMusicPage.parseSong(parsedContent.id); // 解析歌曲
            } else if (window.myMusicPage.currentMethod === 'playlist') {
                await window.myMusicPage.parsePlaylist(parsedContent.id); // 解析歌单
            } else {
                // 无法自动识别时，按当前选择的解析方式尝试解析
                window.myMusicPage.currentMethod === 'link' 
                    ? await window.myMusicPage.parseSong(input) 
                    : await window.myMusicPage.parsePlaylist(input);
            }
        } catch (error) {
            // 解析失败时提示：直接调用showError
            window.myMusicPage.showError('解析失败，请检查输入是否正确');
        }
    },

    /**
     * 解析输入内容：提取ID和类型（歌曲/歌单）
     * @param {string} input - 输入框内容（链接或ID）
     * @returns {object} - {status: 'success'/'error', id: 提取的ID}
     */
    parseInputContent: function(input) {
        // 正则表达式：匹配歌曲链接中的ID
        const songRegex = /song\?id=(\d+)|song\/(\d+)/i;
        // 正则表达式：匹配歌单链接中的ID
        const playlistRegex = /playlist\?id=(\d+)|playlist\/(\d+)/i;
        // 正则表达式：匹配短链接
        const shortLinkRegex = /163cn\.tv\/(\w+)/i;

        let match;

        // 1. 纯数字ID：直接返回ID
        if (/^\d+$/.test(input)) {
            return { status: 'success', id: input };
        }

        // 2. 匹配歌曲链接：提取歌曲ID
        if ((match = songRegex.exec(input))) {
            return { status: 'success', id: match[1] };
        }

        // 3. 匹配歌单链接：提取歌单ID
        if ((match = playlistRegex.exec(input))) {
            return { status: 'success', id: match[1] };
        }

        // 4. 匹配短链接：简化处理为歌曲ID
        if ((match = shortLinkRegex.exec(input))) {
            return { status: 'success', id: match[1] };
        }

        // 无法识别的内容
        return { status: 'error', id: null };
    },

    /**
     * 解析歌曲：调用接口获取歌曲信息并渲染结果
     * @param {string} id - 歌曲ID
     */
    parseSong: async function(id) {
        try {
            // 获取选中的音质
            const quality = document.getElementById('qualitySelect').value;

            // 调用解析接口获取歌曲信息（优先使用jx接口）
            const response = await fetch(`/music/jx?ids=${id}&level=${quality}&type=json`);
            const data = await response.json();

            // 隐藏状态提示
            window.myMusicPage.hideStatus();

            // 接口请求成功（状态码200）
            if (data.status === 200) {
                // 整理歌曲信息
                const songInfo = {
                    id: id,
                    name: data.name || '未知歌曲',
                    ar_name: data.ar_name || data.artist || '未知歌手',
                    al_name: data.al_name || data.album || '未知专辑',
                    pic: data.pic || '',
                    level: data.level || '未知',
                    size: data.size || '未知',
                    url: data.url // 下载链接
                };

                // 保存当前歌曲到播放列表（用于播放功能）
                window.myMusicPage.currentTracks = [{
                    id: songInfo.id, 
                    name: songInfo.name, 
                    ar: [{name: songInfo.ar_name}], 
                    al: {name: songInfo.al_name, picUrl: songInfo.pic}
                }];

                // 渲染歌曲结果到页面
                window.myMusicPage.renderSongResult(songInfo);
            }
            else {
                    throw new Error('歌曲解析失败');
                }
        } catch (error) {
            // 解析失败处理：隐藏状态提示后显示错误
            window.myMusicPage.hideStatus();
            window.myMusicPage.showError('无法获取歌曲信息，请检查ID是否正确');
        }
    },

    /**
     * 解析歌单：调用接口获取歌单信息并渲染结果
     * @param {string} id - 歌单ID
     */
    parsePlaylist: async function(id) {
        try {
            // 调用接口获取歌单信息
            const response = await fetch(`/music/playlist/${id}`);
            const data = await response.json();

            // 隐藏状态提示
            window.myMusicPage.hideStatus();

            // 接口请求成功（状态码200）
            if (data.code === 200) {
                // 处理不同数据结构（兼容不同接口返回格式）
            let playlist, tracks;
            if (data.result) {
                playlist = data.result;
                // 优先检查标准tracks字段，然后检查't-tracks'字段
                tracks = playlist.tracks || playlist['t-tracks'] || [];
            } else if (data.playlist && data.playlist.tracks) {
                playlist = data.playlist;
                tracks = playlist.tracks;
            } else if (data.tracks) {
                tracks = data.tracks;
                playlist = {name: '歌单', trackCount: tracks.length, creator: {nickname: '未知'}, coverImgUrl: ''};
            } else {
                window.myMusicPage.showError('歌单数据格式不正确');
                return;
            }

            // 确保tracks是数组
            if (!Array.isArray(tracks)) {
                window.myMusicPage.showError('歌曲列表格式错误');
                return;
            }

                // 保存歌单歌曲列表（用于播放）
                window.myMusicPage.currentTracks = tracks;
                // 渲染歌单结果到页面
                window.myMusicPage.renderPlaylistResult(playlist);
            } else {
                window.myMusicPage.showError('无法获取歌单信息，请检查ID是否正确');
            }
        } catch (error) {
            window.myMusicPage.hideStatus();
            window.myMusicPage.showError('无法获取歌单信息，请检查ID是否正确');
        }
    },

    /**
     * Meting 通道解析：根据当前解析方式请求 /music/meting
     * @param {string} id - 歌曲ID或歌单ID
     */
    parseWithMeting: async function(id) {
        try {
            const type = window.myMusicPage.currentMethod === 'playlist' ? 'playlist' : 'song';
            const response = await fetch(`/music/meting?type=${type}&id=${encodeURIComponent(id)}`);
            const data = await response.json();
            window.myMusicPage.hideStatus();

            if (data.code !== 200) {
                window.myMusicPage.showError(data.message || 'Meting 解析失败');
                return;
            }

            if (type === 'song') {
                const s = data.song;
                // Meting 返回的 url 指向 type=url 接口，会 302 到网易云 CDN；播放器直连即可拖动进度
                const songInfo = {
                    id: s.id,
                    name: s.name,
                    ar_name: s.artist,
                    al_name: s.album,
                    pic: s.pic || `/music/meting/audio?type=pic&id=${encodeURIComponent(s.id)}`,
                    level: 'Meting',
                    size: '在线音频',
                    url: s.url || `/music/meting/audio?type=url&id=${encodeURIComponent(s.id)}`
                };
                window.myMusicPage.currentTracks = [{
                    id: s.id, name: s.name,
                    ar: [{ name: s.artist }],
                    al: { name: s.album, picUrl: songInfo.pic },
                    streamUrl: songInfo.url
                }];
                window.myMusicPage.renderSongResult(songInfo);
            } else {
                // 歌单：优先使用 Meting 返回的直链，缺失时回退到会 302 的本地入口
                const tracks = (data.tracks || []).map(t => ({
                    id: t.id,
                    name: t.name,
                    artists: [{ name: t.artist }],
                    album: { name: t.album, picUrl: t.pic || `/music/meting/audio?type=pic&id=${encodeURIComponent(t.id)}` },
                    streamUrl: t.url || `/music/meting/audio?type=url&id=${encodeURIComponent(t.id)}`
                }));
                window.myMusicPage.currentTracks = tracks;
                window.myMusicPage.renderPlaylistResult({
                    id: id,
                    name: data.playlist.name,
                    trackCount: tracks.length,
                    coverImgUrl: data.playlist.coverImgUrl,
                    creator: data.playlist.creator,
                    tracks: tracks
                });
            }
        } catch (error) {
            window.myMusicPage.hideStatus();
            window.myMusicPage.showError('Meting 解析失败，请检查地址配置或稍后重试');
        }
    },

    /**
     * 一键转存歌单：调用接口将歌单添加到用户账户
     * @param {string} playlistId - 歌单ID
     */
    transferPlaylist: async function(playlistId) {
        try {
            // 显示加载状态
            // 选择按钮容器中的第二个按钮（转存按钮）
            const transferBtn = document.querySelector('.wy-music-parser .wy-playlist-header .play-all-button:nth-of-type(2)');
            const originalText = transferBtn ? transferBtn.innerHTML : '';
            if (transferBtn) {
                transferBtn.innerHTML = '转存中...';
                transferBtn.disabled = true;
            }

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
            const tracks = playlist.tracks || [];
            const songIds = tracks.map(track => track.id).filter(Boolean);

            // 批量添加：单次请求由后端批量插入（重复歌曲由数据库唯一约束跳过）
            let added = 0;
            try {
                const addResponse = await fetch(`/user/playlist/${newPlaylistId}/add_songs`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ song_ids: songIds })
                });
                const addResult = await addResponse.json();
                if (!addResponse.ok) {
                    throw new Error(addResult.message || `HTTP ${addResponse.status}`);
                }
                added = addResult.added || 0;
            } catch (addError) {
                console.error('批量添加歌曲失败:', addError);
                showToast('转存歌曲时出错: ' + addError.message, 'error');
                return;
            }

            // 在控制台输出添加结果
            console.log(`歌曲添加完成: 新增 ${added}/${songIds.length} 首`);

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
            const transferBtn = document.querySelector('.wy-music-parser .wy-playlist-header .play-all-button:nth-of-type(2)');
            if (transferBtn) {
                transferBtn.innerHTML = '↓ 一键转存';
                transferBtn.disabled = false;
            }
        }
    },

    /**
     * HTML转义函数：防止XSS攻击，安全渲染文本
     * @param {string} text - 需要转义的文本
     * @returns {string} - 转义后的文本
     */
    escapeHtml: function(text) {
        // 复用全局实现：必须同时转义引号，否则拼接 onclick/data-* 属性仍可注入
        return window.escapeHtml(text);
    },
    /**
     * 渲染歌曲结果：将歌曲信息显示到页面
     * @param {object} data - 歌曲信息对象
     */
    renderSongResult: function(data) {
        const container = document.getElementById('resultContainer');
        const esc = window.escapeHtml;
        // 仅允许 http/https/协议相对 URL 进入可点击属性
        const safeUrl = function (value) {
            const text = value == null ? '' : String(value);
            return /^(https?:)?\/\//i.test(text) ? esc(text) : '';
        };
        const name = esc(data.name);
        const artist = esc(data.ar_name);
        const pic = safeUrl(data.pic);
        const url = safeUrl(data.url);

        const coverHtml = pic
            ? `<img src="${pic}" alt="${name} 封面" onerror="this.onerror=null; const div=document.createElement('div'); div.className='cover-placeholder'; div.textContent='♪'; this.closest('.cover-img').appendChild(div); this.remove();">`
            : '<div class="cover-placeholder">♪</div>';

        container.innerHTML = `
            <div class="song-result">
                <div class="song-content">
                    <div class="song-cover">
                        <div class="cover-img">${coverHtml}</div>
                    </div>
                    <div class="song-info">
                        <h2 class="song-title">${name}</h2>
                        <p class="song-artist">${artist}</p>
                        <p class="song-album">${esc(data.al_name)}</p>
                        <div class="song-meta">
                            <span class="meta-item"><span>${esc(data.level)}</span></span>
                            <span class="meta-item"><span>${esc(data.size)}</span></span>
                        </div>
                    </div>
                    <div class="song-actions">
                        <button class="play-button" data-action="play" data-id="${esc(data.id)}" data-name="${name}" data-artist="${artist}" data-pic="${pic}">
                            <span class="btn-glyph">►</span><span>播放</span>
                        </button>
                        <button class="download-button" data-action="download" data-url="${url}" data-filename="${name}-${artist}">
                            <span class="btn-glyph">↓</span><span>下载</span>
                        </button>
                    </div>
                </div>
            </div>
        `;

        // 事件委托：showResult 会重写 innerHTML，直接绑定在按钮上的监听会丢失
        if (!container.__songActionsBound) {
            container.__songActionsBound = true;
            container.addEventListener('click', function (event) {
                const btn = event.target.closest('button[data-action]');
                if (!btn) return;
                event.preventDefault();
                if (btn.dataset.action === 'play') {
                    parseAndPlaySong(btn.dataset.id, btn.dataset.name, btn.dataset.artist, btn.dataset.pic);
                } else if (btn.dataset.action === 'download') {
                    downloadMusicFile(btn.dataset.url, btn.dataset.filename);
                }
            });
        }

        window.myMusicPage.showResult(container.innerHTML);
    },

    /**
     * 渲染歌单结果：将歌单信息和歌曲列表显示到页面
     * @param {object} playlist - 歌单信息对象
     */
    renderPlaylistResult: function(playlist) {
        const container = document.getElementById('resultContainer');

        // 清空容器
        container.innerHTML = '';

        // 创建歌单结果容器
        const playlistResultDiv = document.createElement('div');
        playlistResultDiv.className = 'playlist-result';

        // 创建歌单头部（样式统一由 CSS 类控制）
        const playlistHeader = document.createElement('div');
        playlistHeader.className = 'wy-playlist-header';

        // 创建封面容器
        const playlistCover = document.createElement('div');
        playlistCover.className = 'playlist-cover';

        // 添加封面图片或占位符
        if (playlist.coverImgUrl) {
            const img = document.createElement('img');
            img.src = playlist.coverImgUrl;
            img.alt = playlist.name + '封面';
            img.loading = 'lazy';
            img.decoding = 'async';

            // 添加错误处理
            img.onerror = function() {
                this.onerror = null;
                playlistCover.innerHTML = '';
                const placeholder = document.createElement('div');
                placeholder.className = 'cover-placeholder';
                placeholder.textContent = '♪';
                playlistCover.appendChild(placeholder);
            };

            playlistCover.appendChild(img);
        } else {
            const placeholder = document.createElement('div');
            placeholder.className = 'cover-placeholder';
            placeholder.textContent = '♪';
            playlistCover.appendChild(placeholder);
        }

        // 创建歌单信息容器
        const playlistInfo = document.createElement('div');
        playlistInfo.className = 'playlist-info';

        // 添加歌单标题
        const title = document.createElement('h2');
        title.textContent = playlist.name;
        playlistInfo.appendChild(title);

        // 添加创建者信息
        const creator = document.createElement('p');
        creator.className = 'playlist-creator';
        creator.textContent = '创建者: ' + (playlist.creator?.nickname || '未知');
        playlistInfo.appendChild(creator);

        // 添加歌曲数量
        const count = document.createElement('p');
        count.className = 'playlist-count';
        count.textContent = '共 ' + (playlist.trackCount || playlist.tracks?.length || 0) + '首';
        playlistInfo.appendChild(count);

        // 创建按钮容器，使播放全部和转存按钮水平排列
        const buttonContainer = document.createElement('div');
        buttonContainer.style.display = 'flex';
        buttonContainer.style.gap = '10px';
        buttonContainer.style.marginTop = 'var(--spacing-md)';

        // 添加播放全部按钮
        const playAllBtn = document.createElement('button');
        playAllBtn.className = 'play-all-button';

        const playIcon = document.createElement('span');
        playIcon.className = 'btn-glyph';
        playIcon.textContent = '►';
        playAllBtn.appendChild(playIcon);

        const btnText = document.createElement('span');
        btnText.textContent = '播放全部';
        playAllBtn.appendChild(btnText);

        // 添加点击事件
        playAllBtn.addEventListener('click', function(event) {
            event.preventDefault();
            window.myMusicPage.playPlaylist(event);
        });

        buttonContainer.appendChild(playAllBtn);

        // 添加一键转存按钮
        const transferBtn = document.createElement('button');
        transferBtn.className = 'play-all-button'; // 使用与播放全部按钮相同的类

        const transferIcon = document.createElement('span');
        transferIcon.className = 'btn-glyph';
        transferIcon.textContent = '↓';
        transferBtn.appendChild(transferIcon);

        const transferText = document.createElement('span');
        transferText.textContent = '一键转存';
        transferBtn.appendChild(transferText);

        // 添加点击事件
        transferBtn.addEventListener('click', function(event) {
            event.preventDefault();
            window.myMusicPage.transferPlaylist(playlist.id);
        });

        buttonContainer.appendChild(transferBtn);

        // 将按钮容器添加到playlistInfo
        playlistInfo.appendChild(buttonContainer);

        // 组装头部
        playlistHeader.appendChild(playlistCover);
        playlistHeader.appendChild(playlistInfo);
        playlistResultDiv.appendChild(playlistHeader);

        // 创建歌曲列表容器
        const tracksContainer = document.createElement('div');
        tracksContainer.className = 'tracks-container';

        // 创建表格（样式统一由 CSS 类控制）
        const table = document.createElement('table');
        table.className = 'tracks-table';

        // 创建表头
        const thead = document.createElement('thead');
        const headerRow = document.createElement('tr');

        // 表头单元格
        const headers = [
            { className: 'col-index', text: '#'},
            { className: 'col-title', text: '歌曲'},
            { className: 'col-artist', text: '歌手'},
            { className: 'col-album', text: '专辑'},
            { className: 'col-action', text: '操作'}
        ];

        headers.forEach(headerData => {
            const th = document.createElement('th');
            th.className = headerData.className;
            th.textContent = headerData.text;
            headerRow.appendChild(th);
        });

        thead.appendChild(headerRow);
        table.appendChild(thead);

        // 创建表体
        const tbody = document.createElement('tbody');

        // 遍历歌曲列表
        if (playlist.tracks && Array.isArray(playlist.tracks)) {
            playlist.tracks.forEach((track, index) => {
                // 提取歌曲信息
                const trackName = track.name || '未知歌曲';
                const trackArtist = track.artists 
                    ? track.artists.map(a => a.name || a.ar).join(', ') 
                    : (track.ar ? track.ar.map(a => a.name || a.ar).join(', ') : '未知歌手');
                const trackAlbum = track.album ? track.album.name : '未知专辑';
                const trackId = track.id;
                const coverUrl = track.album ? track.album.picUrl : '';

                // 创建行
                const row = document.createElement('tr');

                // 创建单元格 - 序号
                const indexCell = document.createElement('td');
                indexCell.className = 'col-index';
                indexCell.textContent = index + 1;
                row.appendChild(indexCell);

                // 创建单元格 - 歌曲名
                const titleCell = document.createElement('td');
                titleCell.className = 'col-title';
                titleCell.textContent = trackName;
                row.appendChild(titleCell);

                // 创建单元格 - 歌手
                const artistCell = document.createElement('td');
                artistCell.className = 'col-artist';
                artistCell.textContent = trackArtist;
                row.appendChild(artistCell);

                // 创建单元格 - 专辑
                const albumCell = document.createElement('td');
                albumCell.className = 'col-album';
                albumCell.textContent = trackAlbum;
                row.appendChild(albumCell);

                // 创建单元格 - 操作按钮
                const actionCell = document.createElement('td');
                actionCell.className = 'col-action';

                // 创建播放按钮（样式由 CSS 类控制）
                const playBtn = document.createElement('button');
                playBtn.className = 'track-play-button';
                playBtn.title = '播放 ' + trackName;

                // 添加播放图标
                const icon = document.createElement('span');
                icon.className = 'btn-glyph';
                icon.textContent = '►';
                playBtn.appendChild(icon);

                // 添加点击事件
                playBtn.addEventListener('click', function(event) {
                    event.preventDefault();
                    window.myMusicPage.parseAndPlaySong(trackId, trackName, trackArtist, coverUrl);
                });

                actionCell.appendChild(playBtn);
                row.appendChild(actionCell);

                tbody.appendChild(row);
            });
        }

        table.appendChild(tbody);
        tracksContainer.appendChild(table);
        playlistResultDiv.appendChild(tracksContainer);

        // 将整个结果添加到容器并显示
        container.appendChild(playlistResultDiv);
        // 确保容器可见（不需要调用showResult，因为元素已正确添加）
        container.style.display = 'block';
        const statusContainer = document.getElementById('statusContainer');
        const initialHint = document.getElementById('initialHint');
        if (statusContainer) statusContainer.style.display = 'none';
        if (initialHint) initialHint.style.display = 'none';
    },

    /**
     * 播放歌单全部歌曲：调用底部播放器播放整个歌单
     * @param {Event} event - 点击事件对象
     */
    playPlaylist: function(event) {
        event && event.preventDefault();

        // 检查是否有可播放的歌曲
        if (!window.myMusicPage.currentTracks || window.myMusicPage.currentTracks.length === 0) {
            window.myMusicPage.showError('暂无歌曲可播放');
            return;
        }

        // 检查是否有底部播放器可用
        if (window.playTrackFromPlaylist) {
            // 标准化歌曲对象格式（适配播放器要求）
            // 保留 streamUrl：Meting 模式下播放全部也要走 Meting 本地代理，与单首播放行为一致
            const standardizedTracks = window.myMusicPage.currentTracks.map(track => ({
                id: track.id,
                name: track.name || '未知歌曲',
                artists: track.artists || track.ar || [],
                album: track.album || { picUrl: '' },
                streamUrl: track.streamUrl || null
            }));

            try {
                // 调用底部播放器播放整个歌单（从第0首开始）
                window.playTrackFromPlaylist(standardizedTracks, 0);
            } catch (error) {
                window.myMusicPage.showError('播放失败: 底部播放器异常');
            }
        } else {
            window.myMusicPage.showError('播放器功能不可用');
        }
    },

    /**
     * 解析并播放歌曲：使用底部播放器播放单首歌曲
     * @param {string} id - 歌曲ID
     * @param {string} name - 歌曲名称
     * @param {string} artist - 歌手名称
     * @param {string} cover - 封面图片URL
     * @returns {boolean} - 播放操作是否成功
     */
    parseAndPlaySong: function(id, name, artist, cover) {

        // 验证ID有效性
        if (!id || (typeof id !== 'string' && typeof id !== 'number')) {
            window.myMusicPage.showError('无效的歌曲ID');
            return false;
        }

        // 优先使用全局播放函数（底部播放器）
        if (window.playTrackFromPlaylist) {                
            // 准备标准化的歌曲对象（适配播放器）
            const singleTrack = {
                id: id,
                name: name || '未知歌曲',
                artists: artist ? [{ name: artist }] : [],
                album: { 
                    picUrl: cover || '',
                    name: '未知专辑'
                },
                dt: 0, // 时长（默认0）
                // Meting 通道：直连地址由后端 302 到 CDN，支持进度拖动
                streamUrl: window.myMusicPage.currentChannel === 'meting'
                    ? `/music/meting/audio?type=url&id=${encodeURIComponent(id)}`
                    : null
            };

            try {
                // 调用底部播放器播放歌曲
                window.playTrackFromPlaylist([singleTrack], 0);
                return true;
            } catch (error) {
                window.myMusicPage.showError('播放失败: 底部播放器异常');
                return false;
            }
        } else {
            window.myMusicPage.showError('播放器功能不可用，请刷新页面重试');
            return false;
        }
    },
    /**
     * 重置UI状态：清空所有显示内容，恢复初始状态
     */
    resetUI: function() {
        const resultContainer = document.getElementById('resultContainer');
        const statusContainer = document.getElementById('statusContainer');
        const initialHint = document.getElementById('initialHint');
        const loadingState = document.getElementById('loadingState');
        const errorState = document.getElementById('errorState');

        // 清空结果容器
        resultContainer.innerHTML = '';

        // 重新添加初始提示
        if (!initialHint) {
            const newInitialHint = document.createElement('div');
            newInitialHint.id = 'initialHint';
            newInitialHint.className = 'initial-hint';
            newInitialHint.style.display = 'block';
            newInitialHint.innerHTML = '<p>请在上方输入网易云音乐链接或ID进行解析</p>';
            resultContainer.appendChild(newInitialHint);
        } else {
            initialHint.style.display = 'block';
        }

        // 隐藏状态容器（不占用空间）
        statusContainer.style.display = 'none';
        loadingState.style.display = 'none';
        errorState.style.display = 'none';

        // 显示结果容器
        resultContainer.style.display = 'block';
    },

    /**
     * 显示加载状态
     */
    showLoading: function() {
        const resultContainer = document.getElementById('resultContainer');
        const statusContainer = document.getElementById('statusContainer');
        const loadingState = document.getElementById('loadingState');
        const errorState = document.getElementById('errorState');
        const initialHint = document.getElementById('initialHint');

        // 隐藏结果容器（不占用空间）
        resultContainer.style.display = 'none';
        if (initialHint) initialHint.style.display = 'none';

        // 显示状态容器和加载状态
        statusContainer.style.display = 'block';
        loadingState.style.display = 'block';
        errorState.style.display = 'none';
    },

    /**
     * 显示错误提示
     */
    showError: function(message) {
        const resultContainer = document.getElementById('resultContainer');
        const statusContainer = document.getElementById('statusContainer');
        const loadingState = document.getElementById('loadingState');
        const errorState = document.getElementById('errorState');
        const initialHint = document.getElementById('initialHint');

        // 隐藏结果容器（不占用空间）
        resultContainer.style.display = 'none';
        if (initialHint) initialHint.style.display = 'none';

        // 显示状态容器和错误状态
        statusContainer.style.display = 'block';
        loadingState.style.display = 'none';
        errorState.textContent = message;
        errorState.style.display = 'block';
    },

    /**
     * 显示成功提示
     */
    showSuccess: function(message) {
        const resultContainer = document.getElementById('resultContainer');
        const statusContainer = document.getElementById('statusContainer');
        const loadingState = document.getElementById('loadingState');
        const errorState = document.getElementById('errorState');
        const initialHint = document.getElementById('initialHint');

        // 创建或获取成功状态元素
        let successState = document.getElementById('successState');
        if (!successState) {
            successState = document.createElement('div');
            successState.id = 'successState';
            successState.style.color = '#00b42a';
            successState.style.textAlign = 'center';
            successState.style.padding = '20px';
            successState.style.fontSize = '16px';
            successState.style.border = '1px solid #00b42a';
            successState.style.borderRadius = '8px';
            successState.style.backgroundColor = 'rgba(0, 180, 42, 0.1)';
            statusContainer.appendChild(successState);
        }

        // 隐藏结果容器（不占用空间）
        resultContainer.style.display = 'none';
        if (initialHint) initialHint.style.display = 'none';

        // 显示状态容器和成功状态
        statusContainer.style.display = 'block';
        loadingState.style.display = 'none';
        errorState.style.display = 'none';
        successState.textContent = message;
        successState.style.display = 'block';
    },

    /**
     * 隐藏状态提示（加载/错误）
     */
    hideStatus: function() {
        const statusContainer = document.getElementById('statusContainer');
        const loadingState = document.getElementById('loadingState');
        const errorState = document.getElementById('errorState');

        // 添加元素存在性检查
        if (statusContainer) statusContainer.style.display = 'none';
        if (loadingState) loadingState.style.display = 'none';
        if (errorState) errorState.style.display = 'none';
    },

    /**
     * 显示解析结果
     * @param {HTMLElement|string} content - 要显示的内容
     */
    showResult: function(content) {
        const resultContainer = document.getElementById('resultContainer');
        const statusContainer = document.getElementById('statusContainer');
        const initialHint = document.getElementById('initialHint');

        // 清空结果容器（如果是字符串内容）
        if (typeof content === 'string') {
            resultContainer.innerHTML = content;
        } else if (content instanceof HTMLElement) {
            resultContainer.innerHTML = '';
            resultContainer.appendChild(content);
        }

        // 显示结果容器，隐藏状态容器（不占用空间）
        resultContainer.style.display = 'block';
        statusContainer.style.display = 'none';
        if (initialHint) initialHint.style.display = 'none';
    }
};

// 页面加载完成后初始化
(function() {
    // 初始化函数
    function initMyMusicPage() {
        // 确保DOM完全加载
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initMyMusicPage);
            return;
        }
        // 当前文档里没有解析器节点时不做初始化（例如 SPA 已切到别的页面）
        if (!document.querySelector('.wy-music-parser')) return;

        // 可重复执行：绑定均为赋值操作，重复执行不会产生重复监听
        window.myMusicPage.init();
        window.myMusicPage.initialized = true;
    }

    // 启动初始化
    initMyMusicPage();
})();

/**
 * 解析方式标签切换（歌曲解析 / 歌单解析）
 * 用 document 级事件委托绑定，避免 SPA 切换页面、模板重新渲染后事件丢失。
 * 只绑定一次，重复注入本脚本也不会重复触发。
 */
function bindMethodTabs() {
    if (window.__doc163MethodTabsBound) return;
    window.__doc163MethodTabsBound = true;

    document.addEventListener('click', function (event) {
        const tab = event.target.closest('.wy-music-parser .method-tab');
        if (!tab) return;

        // 同一个选择器容器内的标签互斥
        const container = tab.closest('.method-selector') || document;
        container.querySelectorAll('.method-tab').forEach(function (t) {
            t.classList.toggle('active', t === tab);
        });

        const method = tab.dataset.method || 'link';
        if (window.myMusicPage) {
            window.myMusicPage.currentMethod = method;
        }

        // 根据解析方式更新输入框提示文字
        const input = document.getElementById('musicInput');
        if (input) {
            input.placeholder = method === 'link' ? '请输入网易云音乐链接或ID' : '请输入歌单链接或ID';
        }

        // 歌单解析时隐藏音质选择
        const qualitySelect = document.getElementById('qualitySelect');
        if (qualitySelect) {
            qualitySelect.style.display = method === 'playlist' ? 'none' : 'block';
        }
    });
}

bindMethodTabs();

// 为了解析表格中的歌曲（保持向后兼容但使用完整命名空间）
if (typeof window.parseAndPlaySong === 'undefined') {
    window.parseAndPlaySong = function(id, name, artist, cover) {
        return window.myMusicPage.parseAndPlaySong(id, name, artist, cover);
    };
}
