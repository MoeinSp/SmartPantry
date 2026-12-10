from contextlib import AbstractContextManager

import psycopg

from app.modules.identity.contracts import Account
from app.shared.db import connect


_COLUMNS = "user_id, email, password_hash, display_name, phone, is_admin, created_at"


class PostgresAccountDirectory:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def by_id(self, user_id: int) -> Account | None:
        query = f"""
            SELECT {_COLUMNS}
            FROM identity.users
            WHERE user_id = %(user_id)s
        """
        with self._connect() as conn:
            row = conn.execute(query, {"user_id": user_id}).fetchone()
        return None if row is None else _account(row)

    def by_email(self, email: str) -> Account | None:
        query = f"""
            SELECT {_COLUMNS}
            FROM identity.users
            WHERE email = %(email)s
        """
        with self._connect() as conn:
            row = conn.execute(query, {"email": email}).fetchone()
        return None if row is None else _account(row)

    def by_phone(self, phone: str) -> Account | None:
        query = f"""
            SELECT {_COLUMNS}
            FROM identity.users
            WHERE phone = %(phone)s
        """
        with self._connect() as conn:
            row = conn.execute(query, {"phone": phone}).fetchone()
        return None if row is None else _account(row)

    def create(self, email: str | None, password_hash: str, display_name: str, phone: str | None = None) -> Account:
        query = f"""
            INSERT INTO identity.users (email, password_hash, display_name, phone)
            VALUES (%(email)s, %(password_hash)s, %(display_name)s, %(phone)s)
            RETURNING {_COLUMNS}
        """
        with self._connect() as conn:
            row = conn.execute(
                query,
                {"email": email, "password_hash": password_hash, "display_name": display_name, "phone": phone},
            ).fetchone()
        return _account(row)

    def update_profile(self, user_id: int, display_name: str) -> Account:
        query = f"""
            UPDATE identity.users
            SET display_name = %(display_name)s
            WHERE user_id = %(user_id)s
            RETURNING {_COLUMNS}
        """
        with self._connect() as conn:
            row = conn.execute(query, {"user_id": user_id, "display_name": display_name}).fetchone()
        return _account(row)

    def update_password(self, user_id: int, password_hash: str) -> None:
        query = """
            UPDATE identity.users
            SET password_hash = %(password_hash)s
            WHERE user_id = %(user_id)s
        """
        with self._connect() as conn:
            conn.execute(query, {"user_id": user_id, "password_hash": password_hash})

    # ---- admin panel ----------------------------------------------------------

    def search(self, text: str, limit: int, offset: int, admins_only: bool = False) -> tuple[list[Account], int]:
        """Accounts whose name, email or phone contains text, newest first, and the match count."""
        where = """
            WHERE (%(text)s = ''
               OR display_name ILIKE %(like)s
               OR email ILIKE %(like)s
               OR phone LIKE %(like)s)
              AND (NOT %(admins)s OR is_admin)
        """
        params = {"text": text, "like": f"%{text}%", "admins": admins_only, "limit": limit, "offset": offset}
        with self._connect() as conn:
            total = conn.execute(f"SELECT count(*) AS n FROM identity.users {where}", params).fetchone()["n"]
            rows = conn.execute(
                f"SELECT {_COLUMNS} FROM identity.users {where} ORDER BY created_at DESC, user_id DESC "
                "LIMIT %(limit)s OFFSET %(offset)s",
                params,
            ).fetchall()
        return [_account(row) for row in rows], total

    def set_admin(self, user_id: int, is_admin: bool) -> Account | None:
        query = f"""
            UPDATE identity.users SET is_admin = %(is_admin)s
            WHERE user_id = %(user_id)s
            RETURNING {_COLUMNS}
        """
        with self._connect() as conn:
            row = conn.execute(query, {"user_id": user_id, "is_admin": is_admin}).fetchone()
        return None if row is None else _account(row)

    def delete(self, user_id: int) -> bool:
        """Remove the account; everything it owns goes with it (ON DELETE CASCADE)."""
        with self._connect() as conn:
            row = conn.execute(
                "DELETE FROM identity.users WHERE user_id = %(user_id)s RETURNING user_id", {"user_id": user_id}
            ).fetchone()
        return row is not None

    def signups(self) -> dict[str, int]:
        query = """
            SELECT count(*) AS total,
                   count(*) FILTER (WHERE created_at >= date_trunc('day', now())) AS today,
                   count(*) FILTER (WHERE created_at >= now() - interval '7 days') AS week,
                   count(*) FILTER (WHERE created_at >= now() - interval '30 days') AS month,
                   count(*) FILTER (WHERE phone IS NOT NULL) AS with_phone
            FROM identity.users
        """
        with self._connect() as conn:
            row = conn.execute(query).fetchone()
        return {key: int(row[key]) for key in ("total", "today", "week", "month", "with_phone")}

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


def _account(row: dict) -> Account:
    return Account(
        row["user_id"],
        row["email"],
        row["password_hash"],
        row["display_name"],
        row["phone"],
        row["is_admin"],
        row["created_at"],
    )
