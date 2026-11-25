import threading
from dataclasses import replace
from datetime import datetime

from app.modules.household.contracts import ROLES, Household, Invite, Member
from app.shared.errors import ConflictError


class MemoryHouseholdStore:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._households: dict[int, Household] = {}
        self._members: dict[int, Member] = {}  # one household per user, keyed by user_id
        self._invites: dict[int, Invite] = {}
        self._next_household = 0
        self._next_invite = 0

    def household(self, household_id: int) -> Household | None:
        with self._lock:
            return self._households.get(household_id)

    def membership(self, user_id: int) -> Member | None:
        with self._lock:
            return self._members.get(user_id)

    def create(self, name: str, owner_id: int, now: datetime) -> Household:
        with self._lock:
            if owner_id in self._members:
                raise ConflictError("اول از خانوار فعلی خارج شو")
            self._next_household += 1
            household = Household(self._next_household, name, owner_id)
            self._households[household.household_id] = household
            self._members[owner_id] = Member(household.household_id, owner_id, "owner", now)
            return household

    def rename(self, household_id: int, name: str) -> None:
        with self._lock:
            if household_id in self._households:
                self._households[household_id] = replace(self._households[household_id], name=name)

    def delete(self, household_id: int) -> None:
        with self._lock:
            self._households.pop(household_id, None)
            self._members = {uid: m for uid, m in self._members.items() if m.household_id != household_id}
            self._invites = {iid: i for iid, i in self._invites.items() if i.household_id != household_id}

    def members(self, household_id: int) -> list[Member]:
        with self._lock:
            rows = [m for m in self._members.values() if m.household_id == household_id]
        return sorted(rows, key=lambda m: (ROLES.index(m.role), m.joined_at))

    def set_role(self, household_id: int, user_id: int, role: str) -> None:
        with self._lock:
            member = self._members.get(user_id)
            if member is not None and member.household_id == household_id:
                self._members[user_id] = replace(member, role=role)

    def transfer(self, household_id: int, from_user: int, to_user: int) -> None:
        with self._lock:
            self.set_role(household_id, from_user, "member")
            self.set_role(household_id, to_user, "owner")

    def remove_member(self, household_id: int, user_id: int) -> Member | None:
        with self._lock:
            member = self._members.get(user_id)
            if member is None or member.household_id != household_id:
                return None
            return self._members.pop(user_id)

    def add_invite(
        self, household_id: int, code: str, role: str, created_by: int, expires_at: datetime, max_uses: int
    ) -> Invite:
        with self._lock:
            if any(invite.code == code for invite in self._invites.values()):
                raise ConflictError("duplicate invite code")
            self._next_invite += 1
            invite = Invite(self._next_invite, household_id, code, role, created_by, expires_at, max_uses, 0, None)
            self._invites[invite.invite_id] = invite
            return invite

    def invites(self, household_id: int) -> list[Invite]:
        with self._lock:
            return [i for i in self._invites.values() if i.household_id == household_id]

    def invite_by_code(self, code: str) -> Invite | None:
        with self._lock:
            return next((i for i in self._invites.values() if i.code == code), None)

    def revoke(self, household_id: int, invite_id: int, now: datetime) -> Invite | None:
        with self._lock:
            invite = self._invites.get(invite_id)
            if invite is None or invite.household_id != household_id:
                return None
            if invite.revoked_at is None:
                invite = replace(invite, revoked_at=now)
                self._invites[invite_id] = invite
            return invite

    def redeem(self, invite_id: int, user_id: int, now: datetime) -> Member | None:
        """Use one seat of the invite and add the member, both or neither."""
        with self._lock:
            invite = self._invites.get(invite_id)
            if invite is None or not invite.usable(now) or user_id in self._members:
                return None
            self._invites[invite_id] = replace(invite, uses=invite.uses + 1)
            member = Member(invite.household_id, user_id, invite.role, now)
            self._members[user_id] = member
            return member
