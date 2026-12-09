from contextlib import AbstractContextManager

import psycopg

from app.modules.identity.contracts import Account
from app.shared.db import connect


class PostgresAccountDirectory:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def by_id(self, user_id: int) -> Account | None:
        query = """
            SELECT user_id, email, password_hash, display_name, phone
            FROM identity.users
            WHERE user_id = %(user_id)s
        """
        with self._connect() as conn:
            row = conn.execute(query, {"user_id": user_id}).fetchone()
        return None if row is None else _account(row)

    def by_email(self, email: str) -> Account | None:
        query = """
            SELECT user_id, email, password_hash, display_name, phone
            FROM identity.users
            WHERE email = %(email)s
        """
        with self._connect() as conn:
            row = conn.execute(query, {"email": email}).fetchone()
        return None if row is None else _account(row)

    def by_phone(self, phone: str) -> Account | None:
        query = """
            SELECT user_id, email, password_hash, display_name, phone
            FROM identity.users
            WHERE phone = %(phone)s
        """
        with self._connect() as conn:
            row = conn.execute(query, {"phone": phone}).fetchone()
        return None if row is None else _account(row)

    def create(self, email: str | None, password_hash: str, display_name: str, phone: str | None = None) -> Account:
        query = """
            INSERT INTO identity.users (email, password_hash, display_name, phone)
            VALUES (%(email)s, %(password_hash)s, %(display_name)s, %(phone)s)
            RETURNING user_id, email, password_hash, display_name, phone
        """
        with self._connect() as conn:
            row = conn.execute(
                query,
                {"email": email, "password_hash": password_hash, "display_name": display_name, "phone": phone},
            ).fetchone()
        return _account(row)

    def update_profile(self, user_id: int, display_name: str) -> Account:
        query = """
            UPDATE identity.users
            SET display_name = %(display_name)s
            WHERE user_id = %(user_id)s
            RETURNING user_id, email, password_hash, display_name, phone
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

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


def _account(row: dict) -> Account:
    return Account(row["user_id"], row["email"], row["password_hash"], row["display_name"], row["phone"])
