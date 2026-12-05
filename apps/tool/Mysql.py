# -*- coding: utf-8 -*-
"""MySQL 连接池封装。

- 基于 DBUtils PooledDB，进程内全局单例连接池（加锁初始化，多线程安全）。
- 异常统一记录到应用日志后向上抛出，由调用方的 try/except 决定如何响应，
  不再静默吞掉（否则上层只能靠返回值猜错，排障困难）。
- 返回值约定：
  - select(): 查询结果（DictCursor -> list[dict]），查询失败抛异常。
  - update(): (受影响行数, lastrowid)，执行失败抛异常（已回滚）。
  - sql():    按首条语句关键字分发到 select/update，不做大小写转换
              （转换会破坏 SQL 字符串字面量中的大小写）。
"""
import logging
import re
import threading

import pymysql
from dbutils.pooled_db import PooledDB

from config import current_config

logger = logging.getLogger(__name__)

# 创建全局连接池实例
pool = None
_pool_lock = threading.Lock()


def _get_pool():
    """按需初始化连接池（双重检查加锁）。"""
    global pool
    if pool is None:
        with _pool_lock:
            if pool is None:
                pool = PooledDB(
                    creator=pymysql,  # 使用pymysql作为数据库连接模块
                    maxconnections=50,  # 连接池允许的最大连接数
                    mincached=5,  # 初始化时连接池的空闲连接数量
                    maxcached=20,  # 连接池中空闲连接的最大数量
                    maxshared=0,  # 连接池允许的最大共享连接数（0表示所有连接都是专用的）
                    blocking=True,  # 当没有可用连接时是否阻塞等待
                    maxusage=None,  # 单个连接的最大使用次数（None表示无限制）
                    setsession=[],  # 开始会话前执行的命令列表
                    ping=4,  # 检查连接是否有效的方式
                    host=current_config.DB_HOST,
                    user=current_config.DB_USER,
                    password=current_config.DB_PASSWORD,
                    database=current_config.DB_NAME,
                    port=current_config.DB_PORT,
                    charset='utf8mb4',
                    cursorclass=pymysql.cursors.DictCursor
                )
    return pool


# SELECT/UPDATE 分发用：匹配语句首关键字（跳过前导注释）
_FIRST_KEYWORD = re.compile(r'^\s*(?:--[^\n]*\n|/\*.*?\*/\s*)*(\w+)', re.S)


class Mysql:
    def __init__(self):
        # 从连接池中获取一个连接
        self.db = _get_pool().connection()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self.close()

    def update(self, sql, param=()):
        sql = sql.strip()
        cursor = self.db.cursor()
        try:
            count = cursor.execute(sql, param)
            self.db.commit()
            rowid = cursor.lastrowid
            return count, rowid
        except Exception:
            self.db.rollback()
            logger.exception("SQL 执行失败: %s", sql)
            raise
        finally:
            cursor.close()

    def select(self, sql, param=(), limit=0):
        sql = sql.strip()
        cursor = self.db.cursor()
        try:
            cursor.execute(sql, param)
            return cursor.fetchall() if limit == 0 else cursor.fetchmany(limit)
        except Exception:
            logger.exception("SQL 查询失败: %s", sql)
            raise
        finally:
            cursor.close()
            # SELECT 也会开启事务，归还连接前回滚，避免连接池复用旧快照/长事务
            try:
                self.db.rollback()
            except Exception:
                logger.debug("只读查询回滚失败", exc_info=True)

    def sql(self, sql, param=(), limit=0):
        match = _FIRST_KEYWORD.match(sql)
        keyword = match.group(1).lower() if match else ''
        if keyword in ('select', 'show', 'with'):
            return self.select(sql, param, limit)
        return self.update(sql, param)

    def close(self):
        # 将连接返回到连接池，而不是关闭它
        self.db.close()
