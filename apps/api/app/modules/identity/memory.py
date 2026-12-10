from dataclasses import replace
from datetime import datetime, timedelta, timezone

from app.modules.identity.contracts import Account
from app.shared.users import DEMO_EMAIL, DEMO_NAME, DEMO_PASSWORD_HASH, DEMO_USER_ID


class MemoryAccountDirectory:
    def __init__(self) -> None:
        self._rows = {
            DEMO_USER_ID: Account(DEMO_USER_ID, DEMO_EMAIL, DEMO_PASSWORD_HASH, DEMO_NAME, created_at=_now()),
        }
        self._next_id = DEMO_USER_ID + 1

    def by_id(self, user_id: int) -> Account | None:
        return self._rows.get(user_id)

    def by_email(self, email: str) -> Account | None:
        return next((row for row in self._rows.values() if row.email == email), None)

    def by_phone(self, phone: str) -> Account | None:
        return next((row for row in self._rows.values() if row.phone == phone), None)

    def create(self, email: str | None, password_hash: str, display_name: str, phone: str | None = None) -> Account:
        account = Account(self._next_id, email, password_hash, display_name, phone, created_at=_now())
        self._rows[account.user_id] = account
        self._next_id += 1
        return account

    def update_profile(self, user_id: int, display_name: str) -> Account:
        account = replace(self._rows[user_id], display_name=display_name)
        self._rows[user_id] = account
        return account

    def update_password(self, user_id: int, password_hash: str) -> None:
        self._rows[user_id] = replace(self._rows[user_id], password_hash=password_hash)

    # ---- admin panel ----------------------------------------------------------

    def search(self, text: str, limit: int, offset: int, admins_only: bool = False) -> tuple[list[Account], int]:
        needle = text.lower()
        rows = [
            row
            for row in self._rows.values()
            if (row.is_admin or not admins_only)
            and (not needle
            or needle in row.display_name.lower()
            or needle in (row.email or "").lower()
            or needle in (row.phone or ""))
        ]
        rows.sort(key=lambda row: (row.created_at or _now(), row.user_id), reverse=True)
        return rows[offset : offset + limit], len(rows)

    def set_admin(self, user_id: int, is_admin: bool) -> Account | None:
        if user_id not in self._rows:
            return None
        self._rows[user_id] = replace(self._rows[user_id], is_admin=is_admin)
        return self._rows[user_id]

    def delete(self, user_id: int) -> bool:
        return self._rows.pop(user_id, None) is not None

    def signups(self) -> dict[str, int]:
        now = _now()
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        made = [row.created_at or now for row in self._rows.values()]
        return {
            "total": len(made),
            "today": sum(at >= start for at in made),
            "week": sum(at >= now - timedelta(days=7) for at in made),
            "month": sum(at >= now - timedelta(days=30) for at in made),
            "with_phone": sum(row.phone is not None for row in self._rows.values()),
        }


def _now() -> datetime:
    return datetime.now(timezone.utc)
