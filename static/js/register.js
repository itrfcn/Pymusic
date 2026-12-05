/* 脚本来源：templates/user/register.html */
// 自定义 Toast 通知函数
function showToast(message, type = 'error') {
    const toastContainer = document.getElementById('toastContainer');

    const toast = document.createElement('div');
    toast.classList.add('toast', `toast-${type}`);

    toast.innerHTML = `
            <div class="icon"><i class="fa fa-exclamation-circle"></i></div>
            <div class="message">${window.escapeHtml(message)}</div>
        `;

    toastContainer.appendChild(toast);

    setTimeout(() => {
        if (toast.parentNode) {
            toastContainer.removeChild(toast);
        }
    }, 3000);
}

// 页面加载完成后执行
document.addEventListener('DOMContentLoaded', function () {
    // --- 验证码：点击图片刷新 ---
    const captchaImg = document.getElementById('captchaImg');
    function refreshCaptcha() {
        if (captchaImg) captchaImg.src = '/user/captcha?ts=' + Date.now();
    }
    if (captchaImg) captchaImg.addEventListener('click', refreshCaptcha);

    // --- 表单验证 ---
    const registerForm = document.getElementById('registerForm');
    registerForm.addEventListener('submit', function (e) {
        e.preventDefault(); // 阻止表单默认提交

        const username = document.querySelector('input[name="username"]').value.trim();
        const password = document.querySelector('input[name="password"]').value.trim();
        const passwordConfirm = document.querySelector('input[name="confirm_password"]').value.trim();
        let isValid = true;

        // 检查必填字段
        if (!username || !password || !passwordConfirm) {
            showToast('所有字段均为必填项');
            isValid = false;
        }
        // 检查用户名长度
        else if (username.length < 3 || username.length > 20) {
            showToast('用户名长度应在 3-20 个字符之间');
            isValid = false;
        }
        // 检查密码长度
        else if (password.length < 6 || password.length > 20) {
            showToast('密码长度应在 6-20 个字符之间');
            isValid = false;
        }
        // 检查密码确认
        else if (password !== passwordConfirm) {
            showToast('两次输入的密码不一致');
            isValid = false;
        }

        // 验证通过，提交表单
        if (isValid) {
            // 使用 Ajax 提交表单
            const formData = new FormData(this);

            fetch('/user/register', {
                method: 'POST',
                body: formData
            })
                    .then(response => {
                        // 验证码是一次性的，无论结果如何都刷新一张
                        refreshCaptcha();
                        // 检查响应类型
                        const contentType = response.headers.get('content-type');
                        if (contentType && contentType.includes('application/json')) {
                            return response.json();
                        } else {
                            // 如果是 HTML 响应，可能是 JS.alert 返回的页面
                            return response.text().then(text => {
                                // 尝试从 HTML 中提取错误信息
                                const match = text.match(/alert\(['"](.+?)['"]\)/);
                                if (match) {
                                    showToast(match[1]);
                                } else {
                                    // 如果无法提取信息，显示通用错误
                                    showToast('注册失败，请重试');
                                }
                                return null;
                            });
                        }
                    })
                    .then(data => {
                        if (data && data.message) {
                            // 如果后端返回了 JSON 格式的错误信息
                            showToast(data.message);
                            // 如果注册成功，跳转到登录页面
                            if (data.message.includes('注册成功')) {
                                setTimeout(() => {
                                    window.location.href = '/login';
                                }, 2000);
                            }
                        } else if (data === null) {
                            // 已经处理过错误信息，无需再次处理
                            return;
                        }
                    })
                    .catch(error => {
                        console.error('Error:', error);
                        showToast('系统错误，请稍后重试');
                    });
        }
    });

    // --- 动态生成音频可视化波形 ---
    setTimeout(function () {
        const waveContainer = document.getElementById('waveContainer');
        // 根据屏幕宽度调整波形条数
        const barCount = Math.min(80, Math.max(30, Math.floor(window.innerWidth / 8)));

        for (let i = 0; i < barCount; i++) {
            const bar = document.createElement('div');
            bar.classList.add('wave-bar');
            bar.style.height = `${Math.random() * 30 + 5}px`;
            waveContainer.appendChild(bar);
        }
    }, 300);
});

// 移动端优化：当输入框聚焦时暂停波形动画以提高性能
document.addEventListener('DOMContentLoaded', function () {
    const inputs = document.querySelectorAll('input');
    const waveBars = document.querySelectorAll('.wave-bar');

    inputs.forEach(input => {
        input.addEventListener('focus', function () {
            // 在移动设备上暂停波形动画
            if ('ontouchstart' in window) {
                waveBars.forEach(bar => {
                    bar.style.animationPlayState = 'paused';
                });
            }
        });

        input.addEventListener('blur', function () {
            // 恢复波形动画
            waveBars.forEach(bar => {
                bar.style.animationPlayState = 'running';
            });
        });
    });
});
