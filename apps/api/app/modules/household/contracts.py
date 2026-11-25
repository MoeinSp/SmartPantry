"""Household records and the store port.

A user belongs to at most one household. The owner invites others with a short
code; guests can read but not change anything.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol

Role = Literal["owner", "member", "guest"]
InviteRole = Literal["member", "guest"]
ROLES: tuple[str, ...] = ("owner", "member", "guest")


@dataclass(frozen=True)
class Household:
    household_id: int
    name: str
    created_by: int


@dataclass(frozen=True)
class Member:
    household_id: int
    user_id: int
    role: str
    joined_at: datetime


@dataclass(frozen=True)
class Invite:
    invite_id: int
    household_id: int
    code: str
    role: str
    created_by: int
    expires_at: datetime
    max_uses: int
    uses: int
    revoked_at: datetime | None

    def usable(self, now: datetime) -> bool:
        return self.revoked_at is None and self.expires_at > now and self.uses < self.max_uses


class HouseholdStore(Protocol):
    def household(self, household_id: int) -> Household | None: ...

    def membership(self, user_id: int) -> Member | None: ...

    def create(self, name: str, owner_id: int, now: datetime) -> Household: ...

    def rename(self, household_id: int, name: str) -> None: ...

    def delete(self, household_id: int) -> None: ...

    def members(self, household_id: int) -> list[Member]: ...

    def set_role(self, household_id: int, user_id: int, role: str) -> None: ...

    def transfer(self, household_id: int, from_user: int, to_user: int) -> None: ...

    def remove_member(self, household_id: int, user_id: int) -> Member | None: ...

    def add_invite(
        self, household_id: int, code: str, role: str, created_by: int, expires_at: datetime, max_uses: int
    ) -> Invite: ...

    def invites(self, household_id: int) -> list[Invite]: ...

    def invite_by_code(self, code: str) -> Invite | None: ...

    def revoke(self, household_id: int, invite_id: int, now: datetime) -> Invite | None: ...

    def redeem(self, invite_id: int, user_id: int, now: datetime) -> Member | None: ...
