from dataclasses import dataclass
from datetime import datetime

# Stored instead of a hash for accounts made by SMS code: no password matches it.
NO_PASSWORD = "!"


@dataclass(frozen=True)
class Account:
    user_id: int
    email: str | None
    password_hash: str
    display_name: str
    phone: str | None = None
    is_admin: bool = False
    created_at: datetime | None = None

    @property
    def has_password(self) -> bool:
        return self.password_hash != NO_PASSWORD
