"""Refresh tokens: long-lived, single use, rotated on every refresh.

The raw token is only ever in the client's hands; the store keeps its SHA-256.
Spending a token that was already spent revokes its whole family, so a stolen
token stops working as soon as either the thief or the owner uses it twice.
"""

from contextlib import AbstractContextManager
import hashlib
import secrets
import threading
import time
from dataclasses import dataclass

import psycopg

from app.shared.db import connect
from app.shared.errors import BadRequestError

INVALID = "نشست منقضی شده؛ دوباره وارد شو"


@dataclass(frozen=True)
class RefreshRow:
    user_id: int
    family_id: str
    expires_at: int
    used: bool
    revoked: bool


def _hash(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class MemoryRefreshStore:
    def __init__(self) -> None:
        self._rows: dict[str, dict] = {}
        self._lock = threading.Lock()

    def add(self, token_hash: str, user_id: int, family_id: str, expires_at: int) -> None:
        with self._lock:
            self._rows[token_hash] = {
                "user_id": user_id,
                "family_id": family_id,
                "expires_at": expires_at,
                "used": False,
                "revoked": False,
            }

    def get(self, token_hash: str) -> RefreshRow | None:
        row = self._rows.get(token_hash)
        return None if row is None else RefreshRow(**row)

    def spend(self, token_hash: str) -> bool:
        """Mark the token used; False when it was already used or revoked."""
        with self._lock:
            row = self._rows.get(token_hash)
            if row is None or row["used"] or row["revoked"]:
                return False
            row["used"] = True
            return True

    def revoke_family(self, family_id: str) -> None:
        with self._lock:
            for row in self._rows.values():
                if row["family_id"] == family_id:
                    row["revoked"] = True

    def revoke_user(self, user_id: int) -> None:
        with self._lock:
            for row in self._rows.values():
                if row["user_id"] == user_id:
                    row["revoked"] = True


class PostgresRefreshStore:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)

    def add(self, token_hash: str, user_id: int, family_id: str, expires_at: int) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO identity.refresh_tokens (token_hash, user_id, family_id, expires_at)
                VALUES (%(hash)s, %(user_id)s, %(family)s, to_timestamp(%(exp)s))
                """,
                {"hash": token_hash, "user_id": user_id, "family": family_id, "exp": expires_at},
            )

    def get(self, token_hash: str) -> RefreshRow | None:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT user_id, family_id, EXTRACT(EPOCH FROM expires_at)::bigint AS expires_at,
                       used_at IS NOT NULL AS used, revoked_at IS NOT NULL AS revoked
                FROM identity.refresh_tokens
                WHERE token_hash = %(hash)s
                """,
                {"hash": token_hash},
            ).fetchone()
        return None if row is None else RefreshRow(**row)

    def spend(self, token_hash: str) -> bool:
        # One statement, so two requests racing with the same token can't both win.
        with self._connect() as conn:
            row = conn.execute(
                """
                UPDATE identity.refresh_tokens SET used_at = now()
                WHERE token_hash = %(hash)s AND used_at IS NULL AND revoked_at IS NULL
                RETURNING token_hash
                """,
                {"hash": token_hash},
            ).fetchone()
        return row is not None

    def revoke_family(self, family_id: str) -> None:
        with self._connect() as conn:
            conn.execute(
                "UPDATE identity.refresh_tokens SET revoked_at = now() WHERE family_id = %(f)s AND revoked_at IS NULL",
                {"f": family_id},
            )

    def revoke_user(self, user_id: int) -> None:
        with self._connect() as conn:
            conn.execute(
                "UPDATE identity.refresh_tokens SET revoked_at = now() WHERE user_id = %(u)s AND revoked_at IS NULL",
                {"u": user_id},
            )


class RefreshTokens:
    def __init__(self, store, ttl_seconds: int, clock=time.time) -> None:
        self._store = store
        self._ttl = ttl_seconds
        self._clock = clock

    def issue(self, user_id: int, family_id: str | None = None) -> str:
        raw = secrets.token_urlsafe(32)
        family = family_id or secrets.token_hex(16)
        self._store.add(_hash(raw), user_id, family, int(self._clock()) + self._ttl)
        return raw

    def rotate(self, raw: str) -> tuple[int, str]:
        """Spend the token and return (user_id, next token). Raises when it is not valid."""
        token_hash = _hash(raw)
        row = self._store.get(token_hash)
        if row is None or row.revoked or row.expires_at <= int(self._clock()):
            raise BadRequestError(INVALID)
        if not self._store.spend(token_hash):
            # Already spent: someone holds a copy. End every session in this family.
            self._store.revoke_family(row.family_id)
            raise BadRequestError(INVALID)
        return row.user_id, self.issue(row.user_id, row.family_id)

    def revoke(self, raw: str) -> None:
        row = self._store.get(_hash(raw))
        if row is not None:
            self._store.revoke_family(row.family_id)

    def revoke_user(self, user_id: int) -> None:
        self._store.revoke_user(user_id)
