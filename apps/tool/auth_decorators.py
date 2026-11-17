# -*- coding: utf-8 -*-
"""通用权限装饰器。

从 apps/admin.py 下沉到公共层，供 admin / analytics 等模块共享，
避免蓝图之间的横向依赖。
"""
from functools import wraps

from flask import jsonify, session

from apps.tool.Mysql import Mysql


def admin_required(func):
    """校验当前会话用户是否为管理员。"""

    @wraps(func)
    def decorated_function(*args, **kwargs):
        user_id = session.get('user_id')
        if not user_id:
            return jsonify({'code': 401, 'msg': '未登录', 'data': None}), 401

        with Mysql() as mysql:
            user = mysql.sql("SELECT is_admin FROM user WHERE id = %s AND deleted = 0", [user_id])
            if not user or not user[0]['is_admin']:
                return jsonify({
                    'code': 403,
                    'msg': '没有管理员权限',
                    'data': None
                }), 403

        return func(*args, **kwargs)
    return decorated_function
