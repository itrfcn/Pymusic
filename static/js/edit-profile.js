/* 脚本来源：templates/user/edit_profile.html */
// 显示消息
function showMessage(message, type) {
    const messageElement = document.getElementById('message');
    messageElement.textContent = message;
    messageElement.className = `message ${type}`;
    messageElement.style.display = 'block';

    // 3秒后自动隐藏
    setTimeout(() => {
        messageElement.style.display = 'none';
    }, 3000);
}

// 更新用户名
function updateUsername() {
    const username = document.getElementById('username').value;
    const btn = document.getElementById('save-username-btn');
    btn.disabled = true;

    // 验证用户名
    if (username.length < 3) {
        showMessage('用户名长度不能少于3个字符', 'error');
        return;
    }

    if (username.length > 20) {
        showMessage('用户名长度不能超过20个字符', 'error');
        return;
    }

    if (!/^[a-zA-Z0-9_]+$/.test(username)) {
        showMessage('用户名只能包含字母、数字和下划线', 'error');
        return;
    }

    // 发送请求
    fetch('/user/update_username', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
            'new_username': username
        })
    })
    .then(response => response.json())
    .then(data => {
        if (data.message === '用户名修改成功') {
            showMessage(data.message, 'success');
        } else {
            showMessage(data.message || '用户名更新失败', 'error');
        }
    })
    .catch(error => {
        showMessage('更新失败，请重试', 'error');
        console.error('Error:', error);
    })
    .finally(() => {
        // 1秒后重新启用按钮
        setTimeout(() => {
            btn.disabled = false;
        }, 1000);
    });
}

// 更新密码
function updatePassword() {
    const currentPassword = document.getElementById('current_password').value;
    const newPassword = document.getElementById('new_password').value;
    const confirmPassword = document.getElementById('confirm_password').value;
    const btn = document.getElementById('save-password-btn');
    btn.disabled = true;

    // 验证密码
    if (currentPassword === '') {
        showMessage('请输入当前密码', 'error');
        return;
    }

    if (newPassword.length < 6) {
        showMessage('新密码长度不能少于6个字符', 'error');
        return;
    }

    if (newPassword.length > 20) {
        showMessage('新密码长度不能超过20个字符', 'error');
        return;
    }

    if (newPassword !== confirmPassword) {
        showMessage('两次输入的新密码不一致', 'error');
        return;
    }

    if (newPassword === currentPassword) {
        showMessage('新密码不能与当前密码相同', 'error');
        return;
    }

    if (newPassword.includes(' ')) {
        showMessage('密码不能包含空格', 'error');
        return;
    }

    // 发送请求
    fetch('/user/update_password', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
            'old_password': currentPassword,
            'new_password': newPassword,
            'confirm_password': confirmPassword
        })
    })
    .then(response => response.json())
    .then(data => {
        if (data.message === '密码修改成功') {
            showMessage(data.message, 'success');
            // 清空密码输入框
            document.getElementById('current_password').value = '';
            document.getElementById('new_password').value = '';
            document.getElementById('confirm_password').value = '';
        } else {
            showMessage(data.message || '密码更新失败', 'error');
        }
    })
    .catch(error => {
        showMessage('更新失败，请重试', 'error');
        console.error('Error:', error);
    })
    .finally(() => {
        // 1秒后重新启用按钮
        setTimeout(() => {
            btn.disabled = false;
        }, 1000);
    });
}

// 更新网易云ID
function updateNeteaseUserId() {
    const neteaseUserId = document.getElementById('netease_user_id').value;
    const btn = document.getElementById('save-netease-btn');
    btn.disabled = true;

    // 验证网易云ID
    if (neteaseUserId === '') {
        showMessage('请输入网易云ID', 'error');
        return;
    }

    if (!/^[0-9]+$/.test(neteaseUserId)) {
        showMessage('网易云ID只能包含数字', 'error');
        return;
    }

    if (neteaseUserId.length > 10) {
        showMessage('网易云ID长度不能超过10个字符', 'error');
        return;
    }

    // 发送请求
    fetch('/user/update_netease_user_id', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
            'new_netease_user_id': neteaseUserId
        })
    })
    .then(response => response.json())
    .then(data => {
        if (data.message === '网易云用户ID修改成功') {
            showMessage(data.message, 'success');
        } else {
            showMessage(data.message || '网易云ID更新失败', 'error');
        }
    })
    .catch(error => {
        showMessage('更新失败，请重试', 'error');
        console.error('Error:', error);
    });
}
