/* 脚本来源：templates/index.html */
// Toast通知函数库
const Toast = {
    // 主toast函数
    show: function(message, type = 'info', duration = 3000) {
        const container = document.getElementById('toast-container');
        if (!container) return;

        // 创建toast元素
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;

        // 设置图标
        let iconClass = 'fa-circle-info';
        switch(type) {
            case 'success':
                iconClass = 'fa-circle-check';
                break;
            case 'error':
                iconClass = 'fa-circle-xmark';
                break;
            case 'warning':
                iconClass = 'fa-circle-exclamation';
                break;
        }

        // 设置HTML内容
        toast.innerHTML = `
            <i class="fa-solid ${iconClass} toast-icon"></i>
            <div class="toast-message">${window.escapeHtml(message)}</div>
            <button class="toast-close">
                <i class="fa-solid fa-times"></i>
            </button>
        `;

        // 添加到容器
        container.appendChild(toast);

        // 显示动画
        setTimeout(() => {
            toast.classList.add('show');
        }, 10);

        // 自动隐藏
        const timer = setTimeout(() => {
            this.hide(toast);
        }, duration);

        // 点击关闭按钮
        const closeBtn = toast.querySelector('.toast-close');
        closeBtn.addEventListener('click', () => {
            clearTimeout(timer);
            this.hide(toast);
        });

        // 点击toast本身也可以关闭
        toast.addEventListener('click', (e) => {
            if (e.target !== closeBtn && !closeBtn.contains(e.target)) {
                clearTimeout(timer);
                this.hide(toast);
            }
        });

        return toast;
    },

    // 隐藏toast函数
    hide: function(toast) {
        toast.classList.remove('show');

        // 动画结束后移除元素
        setTimeout(() => {
            if (toast.parentNode) {
                toast.parentNode.removeChild(toast);
            }
        }, 300);
    },

    // 快捷方法
    success: function(message, duration) {
        return this.show(message, 'success', duration);
    },

    error: function(message, duration) {
        return this.show(message, 'error', duration);
    },

    info: function(message, duration) {
        return this.show(message, 'info', duration);
    },

    warning: function(message, duration) {
        return this.show(message, 'warning', duration);
    }
};

// 为了兼容性，创建全局函数
function showToast(message, type, duration) {
    return Toast.show(message, type, duration);
}
