/* 音悦台管理系统 —— 原生 JS 实现（替代丢失源码的 Vue 版本）
   依赖后端 API：
   - POST /admin/login | /admin/logout | GET /admin/me | PUT /admin/profile
   - GET/POST /admin/users | GET/PUT/DELETE /admin/users/<id> | PUT ban/unban/set_admin | POST remove-admin
   - GET /admin/playlists | PUT/DELETE /admin/playlists/<id> | GET /admin/playlists/<id>/songs
   - GET/POST /admin/home_banners | PUT/DELETE /admin/home_banners/<id>
   - GET/POST /admin/home_playlists | PUT/DELETE /admin/home_playlists/<id>
   - GET/PUT /admin/settings
   - GET /analytics/dashboard
*/
(function () {
    'use strict';

    var $ = function (sel) { return document.querySelector(sel); };
    var $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

    /* ---------- 基础工具 ---------- */

    function escHtml(v) {
        if (v === null || v === undefined) return '';
        return String(v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function fmtTime(s) {
        if (!s) return '-';
        /* 后端 datetime 经 jsonify 序列化为 RFC 格式，统一转成本地 YYYY-MM-DD HH:mm:ss */
        var d = new Date(s);
        if (isNaN(d.getTime())) return String(s).slice(0, 19);
        var p = function (n) { return (n < 10 ? '0' : '') + n; };
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
            p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    }

    var toastTimer = null;
    function toast(msg, type) {
        var el = $('#toast');
        el.textContent = msg;
        el.className = 'toast ' + (type || '');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 2600);
    }

    /* ---------- API 封装 ---------- */

    var ADMIN_BASE = window.ADMIN_BASE || '/admin';
    function adminUrl(url) {
        return url.indexOf('/admin/') === 0 ? ADMIN_BASE + url.slice(6) : url;
    }

    function api(method, url, body) {
        var opts = { method: method, headers: {} };
        if (body !== undefined) {
            opts.headers['Content-Type'] = 'application/json';
            opts.body = JSON.stringify(body);
        }
        return fetch(adminUrl(url), opts).then(function (resp) {
            return resp.json().catch(function () { return {}; }).then(function (data) {
                if (resp.status === 401) {
                    showLogin();
                    var err = new Error((data && (data.msg || data.message)) || '未登录');
                    err.handled = true;
                    throw err;
                }
                if (!resp.ok) {
                    err = new Error((data && (data.msg || data.message)) || ('请求失败 ' + resp.status));
                    err.handled = true;
                    throw err;
                }
                return data;
            });
        });
    }

    /* ---------- 视图切换 ---------- */

    var VIEW_TITLES = { dashboard: '仪表盘', users: '用户管理', playlists: '歌单管理', home_banners: '首页轮播', home_playlists: '首页推荐', hot_playlists: '热门歌单', account: '我的账号', settings: '系统设置' };
    var currentView = 'dashboard';

    function showLogin() {
        $('#app-view').classList.add('hidden');
        $('#login-view').classList.remove('hidden');
        refreshAdminCaptcha();
    }

    function refreshAdminCaptcha() {
        var img = $('#admin-captcha-img');
        if (img) img.src = ADMIN_BASE + '/captcha?ts=' + Date.now();
    }

    function showApp() {
        $('#login-view').classList.add('hidden');
        $('#app-view').classList.remove('hidden');
        switchView(currentView);
    }

    function switchView(name) {
        currentView = name;
        $$('#side-menu .menu-item').forEach(function (el) {
            el.classList.toggle('active', el.dataset.view === name);
        });
        $$('.view').forEach(function (el) {
            el.classList.toggle('hidden', el.dataset.view !== name);
        });
        $('#view-title').textContent = VIEW_TITLES[name] || '';
        if (name === 'dashboard') loadDashboard();
        if (name === 'users') loadUsers();
        if (name === 'playlists') loadPlaylists();
        if (name === 'home_banners') loadHomeBanners();
        if (name === 'home_playlists') loadHomePlaylists();
        if (name === 'hot_playlists') loadHotPlaylists();
        if (name === 'account') loadAccount();
        if (name === 'settings') loadSettings();
    }

    /* ---------- 登录 / 登出 ---------- */

    $('#login-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var btn = $('#login-submit');
        var errEl = $('#login-error');
        errEl.classList.add('hidden');
        btn.disabled = true;
        btn.textContent = '登录中…';
        api('POST', '/admin/login', {
            username: $('#login-username').value.trim(),
            password: $('#login-password').value,
            captcha: $('#login-captcha').value.trim()
        }).then(function () {
            $('#login-password').value = '';
            $('#login-captcha').value = '';
            return loadMe();
        }).then(function () {
            showApp();
        }).catch(function (err) {
            if (!err.handled) {
                errEl.textContent = '登录失败，请稍后重试';
            } else {
                errEl.textContent = err.message || '登录失败';
            }
            errEl.classList.remove('hidden');
            refreshAdminCaptcha();
        }).then(function () {
            btn.disabled = false;
            btn.textContent = '登 录';
        });
    });

    $('#admin-captcha-img').addEventListener('click', refreshAdminCaptcha);

    $('#logout-btn').addEventListener('click', function () {
        api('POST', '/admin/logout').catch(function () {}).then(function () {
            showLogin();
        });
    });

    var currentAdminId = null;

    function loadMe() {
        return api('GET', '/admin/me').then(function (resp) {
            var d = (resp && resp.data) || {};
            currentAdminId = d.id || null;
            $('#admin-name').textContent = '管理员：' + (d.username || '');
            $('#setting-username').value = d.username || '';
            return d;
        });
    }

    /* ---------- 通用弹窗 ---------- */

    var modalOkHandler = null;

    function openModal(title, bodyHtml, okText, onOk) {
        $('#modal-title').textContent = title;
        $('#modal-body').innerHTML = bodyHtml;
        $('#modal-ok').textContent = okText || '确定';
        modalOkHandler = onOk || null;
        $('#modal-mask').classList.remove('hidden');
    }

    function closeModal() {
        $('#modal-mask').classList.add('hidden');
        $('#modal-body').innerHTML = '';
        modalOkHandler = null;
        $('#modal-ok').className = 'btn btn-primary';
        var modal = document.querySelector('.modal');
        if (modal) modal.style.width = '';
    }

    $('#modal-close').addEventListener('click', closeModal);
    $('#modal-cancel').addEventListener('click', closeModal);
    $('#modal-mask').addEventListener('click', function (e) {
        if (e.target === $('#modal-mask')) closeModal();
    });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') closeModal();
    });

    $('#modal-ok').addEventListener('click', function () {
        if (modalOkHandler) modalOkHandler();
    });

    function confirmAction(title, text, onOk, danger) {
        var okBtn = $('#modal-ok');
        okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';
        openModal(title, '<p class="confirm-text">' + text + '</p>', '确定', onOk);
    }

    function fieldHtml(label, id, type, value) {
        return '<label class="field"><span>' + escHtml(label) + '</span>' +
            '<input class="input" type="' + type + '" id="' + id + '" value="' + escHtml(value) + '"></label>';
    }

    /* ---------- 仪表盘 ---------- */

    function barChart(container, dataObj) {
        var entries = Object.keys(dataObj || {}).map(function (k) { return [k, dataObj[k]]; });
        if (!entries.length) {
            container.innerHTML = '<div class="empty-tip" style="padding:20px 0">暂无数据</div>';
            return;
        }
        var max = Math.max.apply(null, entries.map(function (e) { return e[1]; })) || 1;
        container.innerHTML = entries.map(function (e) {
            var h = Math.round((e[1] / max) * 90) + 4;
            return '<div class="bar-col" title="' + escHtml(e[0]) + '：' + e[1] + '">' +
                '<span class="bar-val">' + e[1] + '</span>' +
                '<div class="bar-fill" style="height:' + h + 'px"></div>' +
                '<span class="bar-label">' + escHtml(String(e[0]).slice(5)) + '</span></div>';
        }).join('');
    }

    function rankList(container, entries) {
        if (!entries.length) {
            container.innerHTML = '<li class="empty">暂无数据</li>';
            return;
        }
        container.innerHTML = entries.map(function (e) {
            return '<li><span class="k" title="' + escHtml(e[0]) + '">' + escHtml(e[0]) + '</span>' +
                '<span class="v">' + e[1] + '</span></li>';
        }).join('');
    }

    function loadDashboard() {
        api('GET', '/analytics/dashboard').then(function (resp) {
            var d = (resp && resp.data) || {};
            $('#stat-users').textContent = d.total_users != null ? d.total_users : '–';
            $('#stat-visits').textContent = d.total_visits != null ? d.total_visits : '–';
            $('#stat-ips').textContent = d.total_ips != null ? d.total_ips : '–';
            barChart($('#chart-growth'), d.user_growth);
            barChart($('#chart-visits'), d.daily_visits);
            rankList($('#rank-paths'), Object.keys(d.top_paths || {}).map(function (k) { return [k, d.top_paths[k]]; }));
            rankList($('#rank-ips'), Object.keys(d.top_ips || {}).map(function (k) { return [k, d.top_ips[k]]; }));
        }).catch(function (err) {
            if (!err.handled) toast('仪表盘数据加载失败', 'error');
        });
    }

    /* ---------- 用户管理 ---------- */

    var userState = { current: 1, size: 10 };

    function loadUsers() {
        var f = [];
        var name = $('#user-filter-name').value.trim();
        var status = $('#user-filter-status').value;
        var admin = $('#user-filter-admin').value;
        if (name) f.push('username=' + encodeURIComponent(name));
        if (status !== '') f.push('status=' + status);
        if (admin !== '') f.push('is_admin=' + admin);
        var url = '/admin/users?current=' + userState.current + '&size=' + userState.size + (f.length ? '&' + f.join('&') : '');
        api('GET', url).then(function (resp) {
            renderUsers((resp.data && resp.data.records) || []);
            renderPagination('#users-pagination', resp.data, function (page) {
                userState.current = page;
                loadUsers();
            });
        }).catch(function (err) {
            if (!err.handled) toast('用户列表加载失败', 'error');
        });
    }

    function renderUsers(records) {
        var tbody = $('#users-table tbody');
        var empty = $('#users-table').parentElement.querySelector('.empty-tip');
        if (!records.length) {
            tbody.innerHTML = '';
            empty.classList.remove('hidden');
            return;
        }
        empty.classList.add('hidden');
        tbody.innerHTML = records.map(function (u) {
            var statusTag = u.status === 1
                ? '<span class="tag tag-ban">已封禁</span>'
                : '<span class="tag tag-ok">正常</span>';
            var adminTag = u.is_admin
                ? '<span class="tag tag-admin">管理员</span>'
                : '<span class="tag">用户</span>';
            var isSelf = u.id === currentAdminId;
            var actions = ['<button class="btn btn-ghost btn-sm" data-act="edit" data-id="' + u.id + '">编辑</button>'];
            if (isSelf) {
                actions.push('<span class="tag">当前账号</span>');
            } else {
                actions.push(u.status === 1
                    ? '<button class="btn btn-ghost btn-sm" data-act="unban" data-id="' + u.id + '">解封</button>'
                    : '<button class="btn btn-danger btn-sm" data-act="ban" data-id="' + u.id + '">封禁</button>');
                actions.push(u.is_admin
                    ? '<button class="btn btn-ghost btn-sm" data-act="remove-admin" data-id="' + u.id + '">撤管理员</button>'
                    : '<button class="btn btn-ghost btn-sm" data-act="set-admin" data-id="' + u.id + '">设管理员</button>');
                actions.push('<button class="btn btn-danger btn-sm" data-act="delete" data-id="' + u.id + '" data-name="' + escHtml(u.username) + '">删除</button>');
            }
            return '<tr>' +
                '<td>' + u.id + '</td>' +
                '<td>' + escHtml(u.username) + '</td>' +
                '<td>' + escHtml(u.netease_user_id || '-') + '</td>' +
                '<td>' + statusTag + '</td>' +
                '<td>' + adminTag + '</td>' +
                '<td>' + escHtml(fmtTime(u.create_time)) + '</td>' +
                '<td><div class="cell-actions">' + actions.join('') + '</div></td>' +
                '</tr>';
        }).join('');
    }

    /* 统一操作：请求成功后按当前视图刷新 */
    function runAction(method, url, payload, successMsg) {
        return api(method, url, payload).then(function () {
            toast(successMsg, 'success');
            closeModal();
            if (currentView === 'users') loadUsers();
            if (currentView === 'playlists') loadPlaylists();
            if (currentView === 'home_banners') loadHomeBanners();
            if (currentView === 'home_playlists') loadHomePlaylists();
            if (currentView === 'hot_playlists') loadHotPlaylists();
        }).catch(function (err) {
            if (!err.handled) toast(err.message || '操作失败', 'error');
        });
    }

    $('#users-table tbody').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-act]');
        if (!btn) return;
        var act = btn.dataset.act;
        var id = parseInt(btn.dataset.id, 10);

        if (act === 'edit') { openUserEdit(id); return; }
        if (act === 'ban') {
            confirmAction('封禁用户', '确定封禁该用户吗？封禁后其将无法登录。', function () {
                runAction('PUT', '/admin/users/' + id + '/ban', null, '用户已封禁');
            }, true);
        } else if (act === 'unban') {
            confirmAction('解封用户', '确定解封该用户吗？', function () {
                runAction('PUT', '/admin/users/' + id + '/unban', null, '用户已解封');
            });
        } else if (act === 'set-admin') {
            confirmAction('设置管理员', '确定将该用户设为管理员吗？', function () {
                runAction('PUT', '/admin/users/' + id + '/set_admin', null, '已设为管理员');
            });
        } else if (act === 'remove-admin') {
            confirmAction('撤销管理员', '确定撤销该用户的管理员权限吗？', function () {
                runAction('POST', '/admin/users/' + id + '/remove-admin', null, '已撤销管理员权限');
            });
        } else if (act === 'delete') {
            confirmAction('删除用户', '确定删除用户「' + escHtml(btn.dataset.name) + '」吗？其歌单也会一并删除，此操作不可恢复！', function () {
                runAction('DELETE', '/admin/users/' + id, null, '用户已删除');
            }, true);
        }
    });

    $('#user-search-btn').addEventListener('click', function () {
        userState.current = 1;
        loadUsers();
    });

    $('#user-create-btn').addEventListener('click', function () {
        var body =
            fieldHtml('用户名', 'nu-username', 'text', '') +
            fieldHtml('密码（至少6位）', 'nu-password', 'password', '') +
            fieldHtml('网易云用户ID（可空）', 'nu-netease', 'text', '') +
            fieldHtml('设为管理员（0 否 / 1 是）', 'nu-admin', 'text', '0');
        openModal('新建用户', body, '创建', function () {
            var username = $('#nu-username').value.trim();
            var password = $('#nu-password').value;
            if (!username) { toast('用户名不能为空', 'error'); return; }
            if (password.length < 6) { toast('密码至少6位', 'error'); return; }
            var payload = {
                username: username,
                password: password,
                is_admin: parseInt($('#nu-admin').value, 10) === 1 ? 1 : 0
            };
            var netease = $('#nu-netease').value.trim();
            if (netease) payload.netease_user_id = netease;
            api('POST', '/admin/users', payload).then(function () {
                toast('用户创建成功', 'success');
                closeModal();
                loadUsers();
            }).catch(function (err) {
                if (!err.handled) toast(err.message || '创建失败', 'error');
            });
        });
    });

    function openUserEdit(id) {
        api('GET', '/admin/users/' + id).then(function (resp) {
            var u = (resp.data && (resp.data.user || resp.data)) || {};
            var body =
                fieldHtml('用户名', 'eu-username', 'text', u.username || '') +
                fieldHtml('网易云用户ID', 'eu-netease', 'text', u.netease_user_id || '') +
                fieldHtml('状态（0 正常 / 1 封禁）', 'eu-status', 'text', u.status != null ? u.status : 0) +
                fieldHtml('管理员（0 否 / 1 是）', 'eu-admin', 'text', u.is_admin != null ? u.is_admin : 0) +
                fieldHtml('重置密码（留空不修改）', 'eu-password', 'password', '');
            openModal('编辑用户 #' + id, body, '保存', function () {
                var payload = {};
                var username = $('#eu-username').value.trim();
                var status = $('#eu-status').value.trim();
                var admin = $('#eu-admin').value.trim();
                var password = $('#eu-password').value;
                var netease = $('#eu-netease').value.trim();
                if (!username) { toast('用户名不能为空', 'error'); return; }
                if (username !== u.username) payload.username = username;
                if (netease !== String(u.netease_user_id || '')) payload.netease_user_id = netease;
                if (status !== '' && parseInt(status, 10) !== u.status) payload.status = parseInt(status, 10);
                if (admin !== '' && parseInt(admin, 10) !== u.is_admin) payload.is_admin = parseInt(admin, 10);
                if (password) {
                    if (password.length < 6) { toast('密码至少6位', 'error'); return; }
                    payload.password = password;
                }
                if (!Object.keys(payload).length) { toast('没有修改任何字段'); return; }
                runAction('PUT', '/admin/users/' + id, payload, '用户信息已更新');
            });
        }).catch(function (err) {
            if (!err.handled) toast('获取用户详情失败', 'error');
        });
    }

    /* ---------- 歌单管理 ---------- */

    var plState = { current: 1, size: 10 };
    var plCache = [];

    function loadPlaylists() {
        var f = [];
        var name = $('#pl-filter-name').value.trim();
        var user = $('#pl-filter-user').value.trim();
        if (name) f.push('name=' + encodeURIComponent(name));
        if (user) f.push('username=' + encodeURIComponent(user));
        api('GET', '/admin/playlists?current=' + plState.current + '&size=' + plState.size + (f.length ? '&' + f.join('&') : ''))
            .then(function (resp) {
                plCache = (resp.data && resp.data.records) || [];
                renderPlaylists(plCache);
                renderPagination('#playlists-pagination', resp.data, function (page) {
                    plState.current = page;
                    loadPlaylists();
                });
            }).catch(function (err) {
                if (!err.handled) toast('歌单列表加载失败', 'error');
            });
    }

    function renderPlaylists(records) {
        var tbody = $('#playlists-table tbody');
        var empty = $('#playlists-table').parentElement.querySelector('.empty-tip');
        if (!records.length) {
            tbody.innerHTML = '';
            empty.classList.remove('hidden');
            return;
        }
        empty.classList.add('hidden');
        tbody.innerHTML = records.map(function (p) {
            return '<tr>' +
                '<td>' + (p.playlist_id || p.id) + '</td>' +
                '<td>' + escHtml(p.name) + '</td>' +
                '<td>' + escHtml(p.username || '-') + '</td>' +
                '<td>' + (p.song_count != null ? p.song_count : '-') + '</td>' +
                '<td>' + escHtml(fmtTime(p.create_time)) + '</td>' +
                '<td><div class="cell-actions">' +
                '<button class="btn btn-ghost btn-sm" data-act="pl-songs" data-id="' + (p.playlist_id || p.id) + '" data-name="' + escHtml(p.name) + '">查看歌曲</button>' +
                '<button class="btn btn-ghost btn-sm" data-act="pl-edit" data-id="' + (p.playlist_id || p.id) + '">编辑</button>' +
                '<button class="btn btn-danger btn-sm" data-act="pl-del" data-id="' + (p.playlist_id || p.id) + '" data-name="' + escHtml(p.name) + '">删除</button>' +
                '</div></td></tr>';
        }).join('');
    }

    $('#playlists-table tbody').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-act]');
        if (!btn) return;
        var id = parseInt(btn.dataset.id, 10);
        if (btn.dataset.act === 'pl-del') {
            confirmAction('删除歌单', '确定删除歌单「' + escHtml(btn.dataset.name) + '」吗？此操作不可恢复！', function () {
                runAction('DELETE', '/admin/playlists/' + id, null, '歌单已删除');
            }, true);
        } else if (btn.dataset.act === 'pl-edit') {
            openPlaylistEdit(id);
        } else if (btn.dataset.act === 'pl-songs') {
            openPlaylistSongs(id, btn.dataset.name);
        }
    });

    function openPlaylistSongs(id, name) {
        openModal('歌单歌曲：' + name, '<p class="confirm-text">加载中...</p>', '关闭', closeModal);
        var modal = document.querySelector('.modal');
        if (modal) modal.style.width = '900px';  // 歌曲表格 5 列需要更宽（窄屏由 max-width 兜底）
        api('GET', '/admin/playlists/' + id + '/songs').then(function (resp) {
            var songs = (resp.data && resp.data.songs) || [];
            if (!songs.length) {
                $('#modal-body').innerHTML = '<p class="empty-tip">这个歌单还没有歌曲</p>';
                return;
            }
            var html = '<div class="table-wrap"><table class="data-table"><thead><tr>' +
                '<th>#</th><th>歌曲</th><th>歌手</th><th>专辑</th><th>添加时间</th>' +
                '</tr></thead><tbody>' +
                songs.map(function (s, i) {
                    return '<tr><td>' + (i + 1) + '</td>' +
                        '<td>' + escHtml(s.name) + '</td>' +
                        '<td>' + escHtml(s.artist) + '</td>' +
                        '<td>' + escHtml(s.album) + '</td>' +
                        '<td>' + fmtTime(s.add_time) + '</td></tr>';
                }).join('') +
                '</tbody></table></div>';
            $('#modal-body').innerHTML = html;
        }).catch(function (err) {
            if (!err.handled) $('#modal-body').innerHTML = '<p class="confirm-text">歌曲列表加载失败</p>';
        });
    }

    function openPlaylistEdit(id) {
        var row = null;
        for (var i = 0; i < plCache.length; i++) {
            if ((plCache[i].playlist_id || plCache[i].id) === id) { row = plCache[i]; break; }
        }
        var body =
            fieldHtml('歌单名称', 'ep-name', 'text', row ? row.name : '') +
            fieldHtml('封面URL（可空）', 'ep-cover', 'text', row ? (row.cover_url || '') : '') +
            '<label class="field"><span>描述（可空）</span>' +
            '<textarea class="input" id="ep-desc" rows="4">' + escHtml(row ? (row.description || '') : '') + '</textarea></label>';
        openModal('编辑歌单 #' + id, body, '保存', function () {
            var name = $('#ep-name').value.trim();
            if (!name) { toast('歌单名称不能为空', 'error'); return; }
            runAction('PUT', '/admin/playlists/' + id, {
                name: name,
                cover_url: $('#ep-cover').value.trim(),
                description: $('#ep-desc').value
            }, '歌单信息已更新');
        });
    }

    $('#pl-search-btn').addEventListener('click', function () {
        plState.current = 1;
        loadPlaylists();
    });

    /* ---------- 首页轮播图 ---------- */

    var hbCache = [];

    function loadHomeBanners() {
        api('GET', '/admin/home_banners').then(function (resp) {
            hbCache = (resp.data && resp.data.items) || [];
            renderHomeBanners(hbCache);
        }).catch(function (err) {
            if (!err.handled) toast('轮播图加载失败', 'error');
        });
    }

    function renderHomeBanners(items) {
        var tbody = $('#hb-table tbody');
        var empty = $('#hb-table').parentElement.querySelector('.empty-tip');
        if (!items.length) {
            tbody.innerHTML = '';
            if (empty) empty.classList.remove('hidden');
            return;
        }
        if (empty) empty.classList.add('hidden');
        tbody.innerHTML = items.map(function (b) {
            return '<tr>' +
                '<td>' + b.id + '</td>' +
                '<td>' + escHtml(b.title) + '</td>' +
                '<td class="cell-ellipsis" title="' + escHtml(b.image_url) + '">' + escHtml(b.image_url) + '</td>' +
                '<td>' + escHtml(b.link_url || '-') + '</td>' +
                '<td>' + (b.sort_order || 0) + '</td>' +
                '<td>' + (b.status ? '<span class="tag tag-ok">显示</span>' : '<span class="tag">隐藏</span>') + '</td>' +
                '<td><div class="cell-actions">' +
                '<button class="btn btn-ghost btn-sm" data-act="hb-edit" data-id="' + b.id + '">编辑</button>' +
                '<button class="btn btn-danger btn-sm" data-act="hb-del" data-id="' + b.id + '" data-name="' + escHtml(b.title) + '">删除</button>' +
                '</div></td></tr>';
        }).join('');
    }

    function openHomeBannerEdit(item) {
        var isNew = !item;
        var body =
            fieldHtml('标题', 'hb-title', 'text', item ? item.title : '') +
            fieldHtml('图片 URL', 'hb-image', 'text', item ? item.image_url : '') +
            fieldHtml('跳转链接（可空，如 https://...）', 'hb-link', 'text', item ? (item.link_url || '') : '') +
            fieldHtml('描述', 'hb-desc', 'text', item ? (item.description || '') : '') +
            fieldHtml('排序值（越小越靠前）', 'hb-sort', 'number', item ? (item.sort_order || 0) : 0) +
            '<label class="field switch"><input type="checkbox" id="hb-status"' + (!item || item.status ? ' checked' : '') + '><span>在首页显示</span></label>';
        openModal(isNew ? '添加轮播图' : '编辑轮播图 #' + item.id, body, '保存', function () {
            var title = $('#hb-title').value.trim();
            var image = $('#hb-image').value.trim();
            if (!title || !image) { toast('标题和图片地址不能为空', 'error'); return; }
            var payload = {
                title: title, image_url: image,
                link_url: $('#hb-link').value.trim(),
                description: $('#hb-desc').value.trim(),
                sort_order: parseInt($('#hb-sort').value, 10) || 0,
                status: $('#hb-status').checked
            };
            var url = isNew ? '/admin/home_banners' : '/admin/home_banners/' + item.id;
            runAction(isNew ? 'POST' : 'PUT', url, payload, isNew ? '添加成功' : '保存成功');
        });
    }

    $('#hb-create-btn').addEventListener('click', function () { openHomeBannerEdit(null); });

    $('#hb-table tbody').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-act]');
        if (!btn) return;
        var id = parseInt(btn.dataset.id, 10);
        if (btn.dataset.act === 'hb-del') {
            confirmAction('删除轮播图', '确定删除「' + escHtml(btn.dataset.name) + '」吗？', function () {
                runAction('DELETE', '/admin/home_banners/' + id, null, '删除成功');
            }, true);
        } else if (btn.dataset.act === 'hb-edit') {
            for (var i = 0; i < hbCache.length; i++) {
                if (hbCache[i].id === id) { openHomeBannerEdit(hbCache[i]); break; }
            }
        }
    });

    /* ---------- 首页推荐歌单 ---------- */

    var hpCache = [];

    function loadHomePlaylists() {
        api('GET', '/admin/home_playlists').then(function (resp) {
            hpCache = (resp.data && resp.data.items) || [];
            renderHomePlaylists(hpCache);
        }).catch(function (err) {
            if (!err.handled) toast('首页歌单加载失败', 'error');
        });
    }

    function renderHomePlaylists(items) {
        var tbody = $('#hp-table tbody');
        var empty = $('#hp-table').parentElement.querySelector('.empty-tip');
        if (!items.length) {
            tbody.innerHTML = '';
            if (empty) empty.classList.remove('hidden');
            return;
        }
        if (empty) empty.classList.add('hidden');
        tbody.innerHTML = items.map(function (p) {
            return '<tr>' +
                '<td>' + p.id + '</td>' +
                '<td>' + escHtml(p.name) + '</td>' +
                '<td>' + escHtml(p.netease_id) + '</td>' +
                '<td>' + (p.sort_order || 0) + '</td>' +
                '<td>' + (p.status ? '<span class="tag tag-ok">显示</span>' : '<span class="tag">隐藏</span>') + '</td>' +
                '<td>' + escHtml(fmtTime(p.create_time)) + '</td>' +
                '<td><div class="cell-actions">' +
                '<button class="btn btn-ghost btn-sm" data-act="hp-edit" data-id="' + p.id + '">编辑</button>' +
                '<button class="btn btn-danger btn-sm" data-act="hp-del" data-id="' + p.id + '" data-name="' + escHtml(p.name) + '">删除</button>' +
                '</div></td></tr>';
        }).join('');
    }

    function openHomePlaylistEdit(item) {
        var isNew = !item;
        var body =
            fieldHtml('歌单名称', 'hp-name', 'text', item ? item.name : '') +
            fieldHtml('网易云歌单ID', 'hp-nid', 'text', item ? item.netease_id : '') +
            fieldHtml('封面URL（可空）', 'hp-cover', 'text', item ? (item.cover_url || '') : '') +
            fieldHtml('排序值（越小越靠前）', 'hp-sort', 'number', item ? (item.sort_order || 0) : 0) +
            '<label class="field"><span>描述（可空）</span>' +
            '<textarea class="input" id="hp-desc" rows="3">' + escHtml(item ? (item.description || '') : '') + '</textarea></label>' +
            '<label class="field switch"><input type="checkbox" id="hp-status"' + (!item || item.status ? ' checked' : '') + '><span>在首页显示</span></label>';
        openModal(isNew ? '添加推荐歌单' : '编辑推荐歌单 #' + item.id, body, '保存', function () {
            var name = $('#hp-name').value.trim();
            var nid = $('#hp-nid').value.trim();
            if (!name || !nid) { toast('歌单名称和网易云ID不能为空', 'error'); return; }
            var payload = {
                name: name, netease_id: nid,
                cover_url: $('#hp-cover').value.trim(),
                description: $('#hp-desc').value,
                sort_order: parseInt($('#hp-sort').value, 10) || 0,
                status: $('#hp-status').checked
            };
            var url = isNew ? '/admin/home_playlists' : '/admin/home_playlists/' + item.id;
            runAction(isNew ? 'POST' : 'PUT', url, payload, isNew ? '添加成功' : '保存成功');
        });
    }

    $('#hp-create-btn').addEventListener('click', function () { openHomePlaylistEdit(null); });

    $('#hp-table tbody').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-act]');
        if (!btn) return;
        var id = parseInt(btn.dataset.id, 10);
        if (btn.dataset.act === 'hp-del') {
            confirmAction('删除推荐歌单', '确定删除「' + escHtml(btn.dataset.name) + '」吗？', function () {
                runAction('DELETE', '/admin/home_playlists/' + id, null, '删除成功');
            }, true);
        } else if (btn.dataset.act === 'hp-edit') {
            var item = null;
            for (var i = 0; i < hpCache.length; i++) {
                if (hpCache[i].id === id) { item = hpCache[i]; break; }
            }
            if (item) openHomePlaylistEdit(item);
        }
    });

    /* ---------- 热门歌单（本地配置） ---------- */

    var hotCache = [];

    function loadHotPlaylists() {
        api('GET', '/admin/hot_playlists').then(function (resp) {
            hotCache = (resp.data && resp.data.items) || [];
            renderHotPlaylists(hotCache);
        }).catch(function (err) {
            if (!err.handled) toast('热门歌单加载失败', 'error');
        });
    }

    function renderHotPlaylists(items) {
        var tbody = $('#hot-table tbody');
        var empty = $('#hot-table').parentElement.querySelector('.empty-tip');
        if (!items.length) {
            tbody.innerHTML = '';
            if (empty) empty.classList.remove('hidden');
            return;
        }
        if (empty) empty.classList.add('hidden');
        tbody.innerHTML = items.map(function (p) {
            return '<tr>' +
                '<td>' + p.id + '</td>' +
                '<td>' + escHtml(p.name) + '</td>' +
                '<td>' + escHtml(p.netease_id) + '</td>' +
                '<td>' + escHtml(p.tags || '') + '</td>' +
                '<td>' + (p.play_count || 0) + '</td>' +
                '<td>' + (p.track_count || 0) + '</td>' +
                '<td>' + (p.sort_order || 0) + '</td>' +
                '<td>' + (p.status ? '<span class="tag tag-ok">显示</span>' : '<span class="tag">隐藏</span>') + '</td>' +
                '<td><div class="cell-actions">' +
                '<button class="btn btn-ghost btn-sm" data-act="hot-edit" data-id="' + p.id + '">编辑</button>' +
                '<button class="btn btn-danger btn-sm" data-act="hot-del" data-id="' + p.id + '" data-name="' + escHtml(p.name) + '">删除</button>' +
                '</div></td></tr>';
        }).join('');
    }

    function openHotPlaylistEdit(item) {
        var isNew = !item;
        var body =
            fieldHtml('歌单名称', 'hot-name', 'text', item ? item.name : '') +
            fieldHtml('网易云歌单ID', 'hot-nid', 'text', item ? item.netease_id : '') +
            fieldHtml('封面URL（可空）', 'hot-cover', 'text', item ? (item.cover_url || '') : '') +
            fieldHtml('标签（逗号分隔，首个作为分类）', 'hot-tags', 'text', item ? (item.tags || '') : '') +
            fieldHtml('创建者（可空）', 'hot-creator', 'text', item ? (item.creator || '') : '') +
            fieldHtml('播放量', 'hot-play', 'number', item ? (item.play_count || 0) : 0) +
            fieldHtml('歌曲数', 'hot-track', 'number', item ? (item.track_count || 0) : 0) +
            fieldHtml('排序值（越小越靠前）', 'hot-sort', 'number', item ? (item.sort_order || 0) : 0) +
            '<label class="field switch"><input type="checkbox" id="hot-status"' + (!item || item.status ? ' checked' : '') + '><span>显示</span></label>';
        openModal(isNew ? '添加热门歌单' : '编辑热门歌单 #' + item.id, body, '保存', function () {
            var name = $('#hot-name').value.trim();
            var nid = $('#hot-nid').value.trim();
            if (!name || !nid) { toast('歌单名称和网易云ID不能为空', 'error'); return; }
            var payload = {
                name: name, netease_id: nid,
                cover_url: $('#hot-cover').value.trim(),
                tags: $('#hot-tags').value.trim(),
                creator: $('#hot-creator').value.trim(),
                play_count: parseInt($('#hot-play').value, 10) || 0,
                track_count: parseInt($('#hot-track').value, 10) || 0,
                sort_order: parseInt($('#hot-sort').value, 10) || 0,
                status: $('#hot-status').checked
            };
            var url = isNew ? '/admin/hot_playlists' : '/admin/hot_playlists/' + item.id;
            runAction(isNew ? 'POST' : 'PUT', url, payload, isNew ? '添加成功' : '保存成功');
        });
    }

    $('#hot-create-btn').addEventListener('click', function () { openHotPlaylistEdit(null); });

    $('#hot-sync-btn').addEventListener('click', function () {
        confirmAction('同步上游数据', '将从网易云接口拉取热门歌单并写入本地配置（已存在的 ID 会跳过）。', function () {
            runAction('POST', '/admin/hot_playlists/sync', null, '同步完成');
        });
    });

    $('#hot-table tbody').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-act]');
        if (!btn) return;
        var id = parseInt(btn.dataset.id, 10);
        if (btn.dataset.act === 'hot-del') {
            confirmAction('删除热门歌单', '确定删除「' + escHtml(btn.dataset.name) + '」吗？', function () {
                runAction('DELETE', '/admin/hot_playlists/' + id, null, '删除成功');
            }, true);
        } else if (btn.dataset.act === 'hot-edit') {
            var item = null;
            for (var i = 0; i < hotCache.length; i++) {
                if (hotCache[i].id === id) { item = hotCache[i]; break; }
            }
            if (item) openHotPlaylistEdit(item);
        }
    });

    /* ---------- 系统设置 ---------- */

    function loadAccount() {
        loadMe().catch(function () {});
    }

    function loadSettings() {
        loadSystemConfig().catch(function () {});
    }

    function configField(item) {
        var id = 'cfg-' + item.key;
        var value = item.value === null || item.value === undefined ? '' : item.value;
        var input;
        if (item.type === 'bool') {
            input = '<label class="switch"><input type="checkbox" id="' + id + '" data-key="' + escHtml(item.key) + '"' +
                (value ? ' checked' : '') + '><span></span></label>';
        } else if (item.type === 'select') {
            input = '<select class="input" id="' + id + '" data-key="' + escHtml(item.key) + '">' +
                item.options.map(function (opt) {
                    return '<option value="' + escHtml(opt) + '"' + (String(value) === String(opt) ? ' selected' : '') + '>' +
                        escHtml(opt) + '</option>';
                }).join('') + '</select>';
        } else if (item.type === 'textarea') {
            input = '<textarea class="input" id="' + id + '" data-key="' + escHtml(item.key) + '" rows="3">' +
                escHtml(value) + '</textarea>';
        } else {
            input = '<input class="input" type="' + (item.type === 'int' ? 'number' : 'text') + '" id="' + id +
                '" data-key="' + escHtml(item.key) + '" value="' + escHtml(value) + '"' +
                (item.min !== undefined ? ' min="' + item.min + '"' : '') +
                (item.max !== undefined ? ' max="' + item.max + '"' : '') + '>';
        }
        return '<div class="config-field">' +
            '<label for="' + id + '">' + escHtml(item.label) + '</label>' + input +
            '<small>' + escHtml(item.desc || '') + '</small></div>';
    }

    function loadSystemConfig() {
        return api('GET', '/admin/settings').then(function (resp) {
            configItems = (resp.data && resp.data.items) || [];
            configValues = {};
            configGroup = configItems.length ? configItems[0].group : '';
            renderConfigTabs();
            renderConfigGroup();
        }).catch(function (err) {
            $('#system-config-form').innerHTML = '<p class="confirm-text">配置加载失败</p>';
            throw err;
        });
    }

    var configItems = [];
    var configValues = {};
    var configGroup = '';

    function renderConfigTabs() {
        var groups = [];
        configItems.forEach(function (item) {
            if (groups.indexOf(item.group) === -1) groups.push(item.group);
        });
        $('#config-group-tabs').innerHTML = groups.map(function (group) {
            return '<button type="button" class="config-tab' + (group === configGroup ? ' active' : '') +
                '" data-group="' + escHtml(group) + '">' + escHtml(group) + '</button>';
        }).join('');
    }

    function collectCurrentGroupValues() {
        $$('#system-config-form [data-key]').forEach(function (el) {
            var key = el.dataset.key;
            if (el.type === 'checkbox') {
                configValues[key] = el.checked;
            } else if (el.tagName === 'SELECT') {
                configValues[key] = el.value;
            } else {
                configValues[key] = el.type === 'number' ? parseInt(el.value, 10) : el.value;
            }
        });
    }

    function renderConfigGroup() {
        var items = configItems.filter(function (item) { return item.group === configGroup; });
        var html = '<div class="panel config-panel">' +
            '<h3>' + escHtml(configGroup) + '</h3>' +
            '<div class="config-group-items">' + items.map(configField).join('') + '</div></div>';
        $('#system-config-form').innerHTML = html;
    }

    $('#config-group-tabs').addEventListener('click', function (e) {
        var tab = e.target.closest('.config-tab');
        if (!tab || tab.dataset.group === configGroup) return;
        collectCurrentGroupValues();
        configGroup = tab.dataset.group;
        renderConfigTabs();
        renderConfigGroup();
    });

    $('#system-config-form').addEventListener('input', function (e) {
        var el = e.target.closest('[data-key]');
        if (!el) return;
        if (el.type === 'checkbox') configValues[el.dataset.key] = el.checked;
    });

    $('#config-save').addEventListener('click', function () {
        collectCurrentGroupValues();
        var payload = {};
        configItems.forEach(function (item) {
            payload[item.key] = (configValues[item.key] !== undefined)
                ? configValues[item.key]
                : item.value;
        });
        api('PUT', '/admin/settings', payload).then(function () {
            // 解析默认偏好同步到当前页面全局变量，切到解析页立即生效，无需刷新
            if (payload.DEFAULT_PARSE_CHANNEL) window.DEFAULT_PARSE_CHANNEL = payload.DEFAULT_PARSE_CHANNEL;
            if (payload.DEFAULT_PARSE_METHOD) window.DEFAULT_PARSE_METHOD = payload.DEFAULT_PARSE_METHOD;
            toast('设置已保存并立即生效', 'success');
            return loadSystemConfig();
        }).catch(function (err) {
            if (!err.handled) toast(err.message || '保存失败', 'error');
        });
    });

    $('#setting-save').addEventListener('click', function () {
        var username = $('#setting-username').value.trim();
        var password = $('#setting-password').value;
        var password2 = $('#setting-password2').value;
        var payload = {};
        if (username) payload.username = username;
        if (password) {
            if (password.length < 6) { toast('密码至少6位', 'error'); return; }
            if (password !== password2) { toast('两次输入的密码不一致', 'error'); return; }
            payload.password = password;
        }
        if (!Object.keys(payload).length) { toast('请至少填写一项修改'); return; }
        api('PUT', '/admin/profile', payload).then(function () {
            toast('保存成功，下次登录生效', 'success');
            $('#setting-password').value = '';
            $('#setting-password2').value = '';
            return loadMe();
        }).catch(function (err) {
            if (!err.handled) toast(err.message || '保存失败', 'error');
        });
    });

    /* ---------- 分页 ---------- */

    function renderPagination(sel, data, onPage) {
        var el = $(sel);
        data = data || {};
        var pages = data.pages || 1;
        var current = data.current || 1;
        var total = data.total || 0;
        if (pages <= 1 && total === 0) { el.innerHTML = ''; return; }
        el.innerHTML =
            '<button class="btn btn-ghost btn-sm" data-page="prev" ' + (current <= 1 ? 'disabled' : '') + '>上一页</button>' +
            '<span class="page-info">第 ' + current + ' / ' + pages + ' 页，共 ' + total + ' 条</span>' +
            '<button class="btn btn-ghost btn-sm" data-page="next" ' + (current >= pages ? 'disabled' : '') + '>下一页</button>';
        el.querySelectorAll('button[data-page]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                if (btn.disabled) return;
                onPage(btn.dataset.page === 'prev' ? current - 1 : current + 1);
            });
        });
    }

    /* ---------- 侧边菜单 ---------- */

    $('#side-menu').addEventListener('click', function (e) {
        var item = e.target.closest('.menu-item');
        if (item) switchView(item.dataset.view);
    });

    /* ---------- 启动：检查会话 ---------- */

    loadMe().then(function () {
        showApp();
    }).catch(function () {
        /* 401 已由 api() 切到登录界面 */
    });
})();
