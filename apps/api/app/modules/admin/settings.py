"""Key/value settings the admin panel can change while the app runs."""

import threading
from contextlib import AbstractContextManager

import psycopg

from app.shared.db import connect


class PostgresSettingsStore:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def read(self) -> dict[str, str]:
        with self._connect() as conn:
            rows = conn.execute("SELECT key, value FROM admin.settings").fetchall()
        return {row["key"]: row["value"] for row in rows}

    def write(self, values: dict[str, str | None]) -> None:
        """Set each key; None removes it."""
        with self._connect() as conn:
            for key, value in values.items():
                if value is None:
                    conn.execute("DELETE FROM admin.settings WHERE key = %(key)s", {"key": key})
                else:
                    conn.execute(
                        """
                        INSERT INTO admin.settings (key, value) VALUES (%(key)s, %(value)s)
                        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
                        """,
                        {"key": key, "value": value},
                    )

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


class MemorySettingsStore:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._values: dict[str, str] = {}

    def read(self) -> dict[str, str]:
        with self._lock:
            return dict(self._values)

    def write(self, values: dict[str, str | None]) -> None:
        with self._lock:
            for key, value in values.items():
                if value is None:
                    self._values.pop(key, None)
                else:
                    self._values[key] = value
