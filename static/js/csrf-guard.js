/* 全局 CSRF 防护：包装 window.fetch，为所有非 GET 请求自动附加 X-CSRFToken 头。
   token 由后端在响应中写入 csrf_token cookie（HttpOnly=false）。
   必须在页面其它业务脚本之前引入。
   同时提供 window.escapeHtml 工具：任何进入 innerHTML 模板串的用户可控字段
   （歌单名、歌曲名、错误消息等）都必须经过它转义。 */
(function () {
    'use strict';

    function getCookie(name) {
        var match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
        return match ? decodeURIComponent(match[1]) : null;
    }

    window.escapeHtml = function (value) {
        if (value === null || value === undefined) return '';
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    };


    var origFetch = window.fetch.bind(window);

    window.fetch = function (resource, init) {
        init = init || {};
        var method = init.method || '';
        if (!method && typeof Request !== 'undefined' && resource instanceof Request) {
            method = resource.method || '';
        }
        method = (method || 'GET').toUpperCase();

        if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
            var headers = init.headers;
            var usingHeadersObj = typeof Headers !== 'undefined' && headers instanceof Headers;

            if (usingHeadersObj) {
                headers = new Headers(headers);
            } else {
                headers = Object.assign({}, headers || {});
            }

            var token = getCookie('csrf_token');
            if (token) {
                var alreadySet = usingHeadersObj ? headers.has('X-CSRFToken') : !!headers['X-CSRFToken'];
                if (!alreadySet) {
                    if (usingHeadersObj) {
                        headers.set('X-CSRFToken', token);
                    } else {
                        headers['X-CSRFToken'] = token;
                    }
                }
            }
            init.headers = headers;
        }

        return origFetch(resource, init);
    };
})();
