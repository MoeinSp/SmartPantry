from dataclasses import dataclass


@dataclass(frozen=True)
class Account:
    user_id: int
    email: str
    password_hash: str
    display_name: str
