"""Shared Postgres connections.

Every repository used to open a new connection for each statement it ran. A
connection costs several round trips (TCP, TLS, auth) before the query even
starts, so a screen that needed ten statements paid for ten handshakes. The
pool keeps a few connections open per database URL and lends them out.

`connect(url)` is a drop-in for `psycopg.connect(url, row_factory=dict_row)` in
a `with` block: the transaction commits when the block ends cleanly and rolls
back on an exception, and the connection goes back to the pool instead of
closing.
"""

import os
import threading
from contextlib import AbstractContextManager

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

_pools: dict[str, ConnectionPool] = {}
_lock = threading.Lock()


def _size(name: str, default: int) -> int:
    try:
        return max(1, int(os.environ.get(name, default)))
    except ValueError:
        return default


def pool_for(database_url: str) -> ConnectionPool:
    pool = _pools.get(database_url)
    if pool is not None:
        return pool
    with _lock:
        pool = _pools.get(database_url)
        if pool is None:
            pool = ConnectionPool(
                database_url,
                min_size=_size("DB_POOL_MIN", 1),
                max_size=_size("DB_POOL_MAX", 10),
                kwargs={"row_factory": dict_row},
                # A connection the server dropped (restart, idle timeout) is
                # replaced before it is lent out, not discovered by a failed query.
                check=ConnectionPool.check_connection,
                max_idle=300,
                timeout=10,
                name="smartpantry",
                open=True,
            )
            _pools[database_url] = pool
    return pool


def connect(database_url: str) -> AbstractContextManager[psycopg.Connection]:
    return pool_for(database_url).connection()


def close_pools() -> None:
    with _lock:
        for pool in _pools.values():
            pool.close()
        _pools.clear()
