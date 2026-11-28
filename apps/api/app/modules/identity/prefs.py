"""Preferences on the server: one JSON object per user, with a version.

A device sends the keys it changed and the version it last saw. If someone
else wrote since then, the write still wins (last-write-wins, key by key) and
the values it replaced are kept in the change ledger with ``conflict`` set, so
nothing is lost silently.
"""

from contextlib import AbstractContextManager
import json
import threading
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

import psycopg
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from app.shared.db import connect
from app.shared.errors import BadRequestError

_MAX_KEYS = 64
_MAX_BYTES = 8000


@dataclass
class PrefsRow:
    prefs: dict[str, Any] = field(default_factory=dict)
    version: int = 0
    updated_at: datetime | None = None


@dataclass(frozen=True)
class PrefChange:
    change_id: int
    device: str | None
    base_version: int
    new_version: int
    conflict: bool
    changed: dict[str, Any]
    overwritten: dict[str, Any]
    created_at: datetime


class PrefsOut(BaseModel):
    prefs: dict[str, Any]
    version: int
    updated_at: datetime | None = None
    # True when this write landed on top of changes the device hadn't seen.
    conflict: bool = False


class PrefsIn(BaseModel):
    changes: dict[str, Any] = Field(default_factory=dict)
    base_version: int = Field(default=0, ge=0)
    device: str | None = Field(default=None, max_length=64)


class PrefChangeOut(BaseModel):
    change_id: int
    device: str | None
    base_version: int
    new_version: int
    conflict: bool
    changed: dict[str, Any]
    overwritten: dict[str, Any]
    created_at: datetime


class MemoryPrefsStore:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._rows: dict[int, PrefsRow] = {}
        self._ledger: dict[int, list[PrefChange]] = {}
        self._next = 0

    def get(self, user_id: int) -> PrefsRow:
        with self._lock:
            row = self._rows.get(user_id, PrefsRow())
            return PrefsRow(dict(row.prefs), row.version, row.updated_at)

    def write(self, user_id: int, changes: dict, base_version: int, device: str | None, now: datetime):
        with self._lock:
            row = self._rows.get(user_id, PrefsRow())
            merged, conflict, overwritten = _merge(row, changes, base_version)
            version = row.version + 1
            self._rows[user_id] = PrefsRow(merged, version, now)
            self._next += 1
            entry = PrefChange(self._next, device, base_version, version, conflict, changes, overwritten, now)
            self._ledger.setdefault(user_id, []).append(entry)
            return PrefsRow(dict(merged), version, now), conflict

    def changes(self, user_id: int, limit: int) -> list[PrefChange]:
        with self._lock:
            return list(reversed(self._ledger.get(user_id, [])))[:limit]


class PostgresPrefsStore:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def get(self, user_id: int) -> PrefsRow:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT prefs, version, updated_at FROM identity.user_prefs WHERE user_id = %s", (user_id,)
            ).fetchone()
        return PrefsRow() if row is None else PrefsRow(dict(row["prefs"]), int(row["version"]), row["updated_at"])

    def write(self, user_id: int, changes: dict, base_version: int, device: str | None, now: datetime):
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO identity.user_prefs (user_id) VALUES (%s) ON CONFLICT (user_id) DO NOTHING", (user_id,)
            )
            row = conn.execute(
                "SELECT prefs, version FROM identity.user_prefs WHERE user_id = %s FOR UPDATE", (user_id,)
            ).fetchone()
            assert row is not None
            current = PrefsRow(dict(row["prefs"]), int(row["version"]))
            merged, conflict, overwritten = _merge(current, changes, base_version)
            version = current.version + 1
            conn.execute(
                "UPDATE identity.user_prefs SET prefs = %s, version = %s, updated_at = %s WHERE user_id = %s",
                (Jsonb(merged), version, now, user_id),
            )
            conn.execute(
                """
                INSERT INTO identity.pref_changes
                    (user_id, device, base_version, new_version, conflict, changed, overwritten, created_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (user_id, device, base_version, version, conflict, Jsonb(changes), Jsonb(overwritten), now),
            )
        return PrefsRow(merged, version, now), conflict

    def changes(self, user_id: int, limit: int) -> list[PrefChange]:
        query = """
            SELECT change_id, device, base_version, new_version, conflict, changed, overwritten, created_at
            FROM identity.pref_changes WHERE user_id = %s ORDER BY change_id DESC LIMIT %s
        """
        with self._connect() as conn:
            rows = conn.execute(query, (user_id, limit)).fetchall()
        return [
            PrefChange(
                int(r["change_id"]),
                r["device"],
                int(r["base_version"]),
                int(r["new_version"]),
                bool(r["conflict"]),
                dict(r["changed"]),
                dict(r["overwritten"]),
                r["created_at"],
            )
            for r in rows
        ]

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


class PrefsService:
    def __init__(self, store) -> None:
        self._store = store

    def get(self, user_id: int) -> PrefsOut:
        row = self._store.get(user_id)
        return PrefsOut(prefs=row.prefs, version=row.version, updated_at=row.updated_at)

    def write(self, user_id: int, body: PrefsIn) -> PrefsOut:
        if len(body.changes) > _MAX_KEYS or len(json.dumps(body.changes, ensure_ascii=False)) > _MAX_BYTES:
            raise BadRequestError("تنظیمات خیلی بزرگ است")
        if any(not key or len(key) > 40 for key in body.changes):
            raise BadRequestError("نام تنظیم معتبر نیست")
        now = datetime.now(timezone.utc)
        row, conflict = self._store.write(user_id, body.changes, body.base_version, body.device, now)
        return PrefsOut(prefs=row.prefs, version=row.version, updated_at=row.updated_at, conflict=conflict)

    def changes(self, user_id: int, limit: int) -> list[PrefChangeOut]:
        return [PrefChangeOut(**vars(change)) for change in self._store.changes(user_id, limit)]


def _merge(row: PrefsRow, changes: dict, base_version: int) -> tuple[dict, bool, dict]:
    """New prefs, whether the write was based on a stale version, and what it replaced.

    A null value removes the key, so the device falls back to its default.
    """
    conflict = base_version != row.version
    merged = dict(row.prefs)
    overwritten = {key: row.prefs[key] for key in changes if key in row.prefs and row.prefs[key] != changes[key]}
    for key, value in changes.items():
        if value is None:
            merged.pop(key, None)
        else:
            merged[key] = value
    return merged, conflict, overwritten
