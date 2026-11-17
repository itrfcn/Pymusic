# -*- coding: utf-8 -*-
"""密码哈希与登录限速工具。

- 密码统一使用 werkzeug 的 scrypt 慢哈希（自带的强哈希，无需额外依赖）。
- 兼容历史数据：旧账号存储的是无盐 SHA-256，登录验证通过后自动升级为 scrypt。
- 提供进程内的登录失败限速（防暴力破解）。
"""
import hashlib
import time
from collections import defaultdict

from werkzeug.security import check_password_hash, generate_password_hash

# 登录失败限速参数
FAIL_WINDOW_SECONDS = 600      # 10 分钟滑动窗口
FAIL_MAX_ATTEMPTS = 5          # 窗口内最多失败次数
LOCK_SECONDS = 900             # 触发后锁定 15 分钟

_failures = defaultdict(list)  # username -> [失败时间戳]
_locked_until = {}             # username -> 锁定截止时间


def hash_password(plain: str) -> str:
    """生成 scrypt 慢哈希。"""
    return generate_password_hash(plain, method='scrypt')


def verify_password(stored_hash: str, plain: str):
    """校验密码。

    返回 (是否通过, 升级哈希)：
    - 存量 SHA-256 账号校验通过时返回新的 scrypt 哈希，调用方应回写数据库。
    - 新式哈希校验通过时升级哈希为 None。
    """
    if not stored_hash:
        return False, None
    if stored_hash.startswith(('scrypt:', 'pbkdf2:')):
        return check_password_hash(stored_hash, plain), None
    legacy = hashlib.sha256(plain.encode()).hexdigest()
    if stored_hash.lower() == legacy:
        return True, hash_password(plain)
    return False, None


def is_login_locked(username: str) -> int:
    """返回剩余锁定秒数，0 表示未锁定。"""
    until = _locked_until.get(username)
    if until is None:
        return 0
    remaining = int(until - time.time())
    if remaining <= 0:
        # 锁定已过期才清理状态，未锁定时不能动失败计数
        _locked_until.pop(username, None)
        _failures.pop(username, None)
        return 0
    return remaining


def record_login_failure(username: str):
    """记录一次登录失败，达到阈值则锁定。"""
    now = time.time()
    window = [t for t in _failures[username] if now - t < FAIL_WINDOW_SECONDS]
    window.append(now)
    _failures[username] = window
    if len(window) >= FAIL_MAX_ATTEMPTS:
        _locked_until[username] = now + LOCK_SECONDS
        _failures.pop(username, None)


def clear_login_failures(username: str):
    """登录成功后清除失败记录。"""
    _failures.pop(username, None)
    _locked_until.pop(username, None)
