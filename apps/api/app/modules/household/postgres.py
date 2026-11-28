from contextlib import AbstractContextManager
from datetime import datetime

import psycopg

from app.modules.household.contracts import Household, Invite, Member
from app.shared.db import connect
from app.shared.errors import ConflictError

_INVITE_COLUMNS = "invite_id, household_id, code, role, created_by, expires_at, max_uses, uses, revoked_at"
_MEMBER_COLUMNS = "household_id, user_id, role, joined_at"


class PostgresHouseholdStore:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def household(self, household_id: int) -> Household | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT household_id, name, created_by FROM household.households WHERE household_id = %s",
                (household_id,),
            ).fetchone()
        return None if row is None else _household(row)

    def membership(self, user_id: int) -> Member | None:
        with self._connect() as conn:
            row = conn.execute(
                f"SELECT {_MEMBER_COLUMNS} FROM household.members WHERE user_id = %s", (user_id,)
            ).fetchone()
        return None if row is None else _member(row)

    def create(self, name: str, owner_id: int, now: datetime) -> Household:
        try:
            with self._connect() as conn:
                row = conn.execute(
                    """
                    INSERT INTO household.households (name, created_by) VALUES (%s, %s)
                    RETURNING household_id, name, created_by
                    """,
                    (name, owner_id),
                ).fetchone()
                assert row is not None
                conn.execute(
                    "INSERT INTO household.members (household_id, user_id, role, joined_at) VALUES (%s, %s, 'owner', %s)",
                    (row["household_id"], owner_id, now),
                )
        except psycopg.errors.UniqueViolation as exc:
            raise ConflictError("اول از خانوار فعلی خارج شو") from exc
        return _household(row)

    def rename(self, household_id: int, name: str) -> None:
        with self._connect() as conn:
            conn.execute("UPDATE household.households SET name = %s WHERE household_id = %s", (name, household_id))

    def delete(self, household_id: int) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM household.households WHERE household_id = %s", (household_id,))

    def members(self, household_id: int) -> list[Member]:
        query = f"""
            SELECT {_MEMBER_COLUMNS} FROM household.members
            WHERE household_id = %s
            ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'member' THEN 1 ELSE 2 END, joined_at
        """
        with self._connect() as conn:
            rows = conn.execute(query, (household_id,)).fetchall()
        return [_member(row) for row in rows]

    def set_role(self, household_id: int, user_id: int, role: str) -> None:
        with self._connect() as conn:
            conn.execute(
                "UPDATE household.members SET role = %s WHERE household_id = %s AND user_id = %s",
                (role, household_id, user_id),
            )

    def transfer(self, household_id: int, from_user: int, to_user: int) -> None:
        # Demote first: the partial unique index allows one owner at a time.
        with self._connect() as conn:
            conn.execute(
                "UPDATE household.members SET role = 'member' WHERE household_id = %s AND user_id = %s",
                (household_id, from_user),
            )
            conn.execute(
                "UPDATE household.members SET role = 'owner' WHERE household_id = %s AND user_id = %s",
                (household_id, to_user),
            )

    def remove_member(self, household_id: int, user_id: int) -> Member | None:
        with self._connect() as conn:
            row = conn.execute(
                f"DELETE FROM household.members WHERE household_id = %s AND user_id = %s RETURNING {_MEMBER_COLUMNS}",
                (household_id, user_id),
            ).fetchone()
        return None if row is None else _member(row)

    def add_invite(
        self, household_id: int, code: str, role: str, created_by: int, expires_at: datetime, max_uses: int
    ) -> Invite:
        query = f"""
            INSERT INTO household.invites (household_id, code, role, created_by, expires_at, max_uses)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING {_INVITE_COLUMNS}
        """
        try:
            with self._connect() as conn:
                row = conn.execute(query, (household_id, code, role, created_by, expires_at, max_uses)).fetchone()
        except psycopg.errors.UniqueViolation as exc:
            raise ConflictError("duplicate invite code") from exc
        assert row is not None
        return _invite(row)

    def invites(self, household_id: int) -> list[Invite]:
        with self._connect() as conn:
            rows = conn.execute(
                f"SELECT {_INVITE_COLUMNS} FROM household.invites WHERE household_id = %s ORDER BY invite_id",
                (household_id,),
            ).fetchall()
        return [_invite(row) for row in rows]

    def invite_by_code(self, code: str) -> Invite | None:
        with self._connect() as conn:
            row = conn.execute(f"SELECT {_INVITE_COLUMNS} FROM household.invites WHERE code = %s", (code,)).fetchone()
        return None if row is None else _invite(row)

    def revoke(self, household_id: int, invite_id: int, now: datetime) -> Invite | None:
        query = f"""
            UPDATE household.invites SET revoked_at = COALESCE(revoked_at, %s)
            WHERE household_id = %s AND invite_id = %s
            RETURNING {_INVITE_COLUMNS}
        """
        with self._connect() as conn:
            row = conn.execute(query, (now, household_id, invite_id)).fetchone()
        return None if row is None else _invite(row)

    def redeem(self, invite_id: int, user_id: int, now: datetime) -> Member | None:
        """Use one seat of the invite and add the member in one transaction."""
        try:
            with self._connect() as conn:
                seat = conn.execute(
                    """
                    UPDATE household.invites SET uses = uses + 1
                    WHERE invite_id = %s AND revoked_at IS NULL AND expires_at > %s AND uses < max_uses
                    RETURNING household_id, role
                    """,
                    (invite_id, now),
                ).fetchone()
                if seat is None:
                    return None
                row = conn.execute(
                    f"""
                    INSERT INTO household.members (household_id, user_id, role, joined_at)
                    VALUES (%s, %s, %s, %s)
                    RETURNING {_MEMBER_COLUMNS}
                    """,
                    (seat["household_id"], user_id, seat["role"], now),
                ).fetchone()
        except psycopg.errors.UniqueViolation:
            return None  # already in a household; the seat is rolled back with it
        return None if row is None else _member(row)

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


def _household(row: dict) -> Household:
    return Household(int(row["household_id"]), str(row["name"]), int(row["created_by"]))


def _member(row: dict) -> Member:
    return Member(int(row["household_id"]), int(row["user_id"]), str(row["role"]), row["joined_at"])


def _invite(row: dict) -> Invite:
    return Invite(
        invite_id=int(row["invite_id"]),
        household_id=int(row["household_id"]),
        code=str(row["code"]),
        role=str(row["role"]),
        created_by=int(row["created_by"]),
        expires_at=row["expires_at"],
        max_uses=int(row["max_uses"]),
        uses=int(row["uses"]),
        revoked_at=row["revoked_at"],
    )
