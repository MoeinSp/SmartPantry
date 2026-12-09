from dataclasses import replace

from app.modules.identity.contracts import Account
from app.shared.users import DEMO_EMAIL, DEMO_NAME, DEMO_PASSWORD_HASH, DEMO_USER_ID


class MemoryAccountDirectory:
    def __init__(self) -> None:
        self._rows = {
            DEMO_USER_ID: Account(DEMO_USER_ID, DEMO_EMAIL, DEMO_PASSWORD_HASH, DEMO_NAME),
        }
        self._next_id = DEMO_USER_ID + 1

    def by_id(self, user_id: int) -> Account | None:
        return self._rows.get(user_id)

    def by_email(self, email: str) -> Account | None:
        return next((row for row in self._rows.values() if row.email == email), None)

    def by_phone(self, phone: str) -> Account | None:
        return next((row for row in self._rows.values() if row.phone == phone), None)

    def create(self, email: str | None, password_hash: str, display_name: str, phone: str | None = None) -> Account:
        account = Account(self._next_id, email, password_hash, display_name, phone)
        self._rows[account.user_id] = account
        self._next_id += 1
        return account

    def update_profile(self, user_id: int, display_name: str) -> Account:
        account = replace(self._rows[user_id], display_name=display_name)
        self._rows[user_id] = account
        return account

    def update_password(self, user_id: int, password_hash: str) -> None:
        self._rows[user_id] = replace(self._rows[user_id], password_hash=password_hash)
