"""Households: create one, invite with a code or link, join, and manage roles.

Roles: the owner manages members and invites; members change shared data;
guests only read. Each user is in at most one household.
"""

import re
import secrets
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

from app.modules.household.contracts import Household, HouseholdStore, Invite, Member
from app.modules.household.schemas import (
    HouseholdIn,
    HouseholdOut,
    InviteIn,
    InviteOut,
    InvitePreviewOut,
    JoinIn,
    MemberOut,
    MyHouseholdOut,
    RolePatch,
)
from app.shared.errors import BadRequestError, ConflictError, ForbiddenError, NotFoundError

# No 0/O, 1/I/L: codes are read aloud and typed by hand.
_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
_CODE_LENGTH = 8
_MAX_MEMBERS = 12
_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


def normalize_code(raw: str) -> str:
    """Upper case, Persian/Arabic digits to Latin, spaces and dashes dropped."""
    return re.sub(r"[\s\-]", "", raw.translate(_DIGITS)).upper()


def new_code() -> str:
    return "".join(secrets.choice(_ALPHABET) for _ in range(_CODE_LENGTH))


class HouseholdService:
    def __init__(
        self,
        store: HouseholdStore,
        names: Callable[[int], str],
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self._store = store
        self._names = names
        self._clock = clock or (lambda: datetime.now(timezone.utc))

    # Read side, also used by other modules through ports later.
    def membership(self, user_id: int) -> Member | None:
        return self._store.membership(user_id)

    def data_owner(self, user_id: int) -> tuple[int, str | None]:
        """Whose rows a request reads and writes, and the caller's role.

        Shared data (pantry, lists, recipes, plan) stays keyed by the creator's
        user id, so no table changes and nothing moves on join or leave. A
        member's own data is hidden while they are in a household and back
        when they leave.
        """
        member = self._store.membership(user_id)
        if member is None:
            return user_id, None
        household = self._store.household(member.household_id)
        if household is None:
            return user_id, None
        return household.created_by, member.role

    def mine(self, user_id: int) -> MyHouseholdOut:
        member = self._store.membership(user_id)
        return MyHouseholdOut(household=None if member is None else self._view(member))

    def create(self, user_id: int, body: HouseholdIn) -> HouseholdOut:
        if self._store.membership(user_id) is not None:
            raise ConflictError("اول از خانوار فعلی خارج شو")
        self._store.create(_name(body.name), user_id, self._clock())
        return self._view(self._member(user_id))

    def rename(self, user_id: int, body: HouseholdIn) -> HouseholdOut:
        owner = self._owner(user_id)
        self._store.rename(owner.household_id, _name(body.name))
        return self._view(owner)

    def invite(self, user_id: int, body: InviteIn) -> InviteOut:
        owner = self._owner(user_id)
        expires_at = self._clock() + timedelta(days=body.days)
        for _ in range(5):
            try:
                invite = self._store.add_invite(
                    owner.household_id, new_code(), body.role, user_id, expires_at, body.max_uses
                )
                return _invite_out(invite)
            except ConflictError:
                continue  # code collision, draw another
        raise ConflictError("ساخت کد دعوت ممکن نشد. دوباره تلاش کن.")

    def revoke(self, user_id: int, invite_id: int) -> InviteOut:
        owner = self._owner(user_id)
        invite = self._store.revoke(owner.household_id, invite_id, self._clock())
        if invite is None:
            raise NotFoundError("این دعوت پیدا نشد")
        return _invite_out(invite)

    def preview(self, code: str) -> InvitePreviewOut:
        invite = self._usable_invite(code)
        household = self._store.household(invite.household_id)
        if household is None:
            raise NotFoundError("این کد دعوت معتبر نیست")
        return InvitePreviewOut(
            household_name=household.name,
            role=invite.role,
            member_count=len(self._store.members(household.household_id)),
            expires_at=invite.expires_at,
        )

    def join(self, user_id: int, body: JoinIn) -> HouseholdOut:
        if self._store.membership(user_id) is not None:
            raise ConflictError("اول از خانوار فعلی خارج شو")
        invite = self._usable_invite(body.code)
        if len(self._store.members(invite.household_id)) >= _MAX_MEMBERS:
            raise BadRequestError("این خانوار پر است")
        member = self._store.redeem(invite.invite_id, user_id, self._clock())
        if member is None:
            raise BadRequestError("این دعوت دیگر معتبر نیست")
        return self._view(member)

    def set_role(self, user_id: int, target_id: int, body: RolePatch) -> HouseholdOut:
        owner = self._owner(user_id)
        if target_id == user_id:
            raise BadRequestError("نقش خودت را نمی‌توانی تغییر بدهی")
        target = self._store.membership(target_id)
        if target is None or target.household_id != owner.household_id:
            raise NotFoundError("این عضو در خانوار نیست")
        if body.role == "owner":
            self._store.transfer(owner.household_id, user_id, target_id)
        else:
            self._store.set_role(owner.household_id, target_id, body.role)
        return self._view(self._member(user_id))

    def remove(self, user_id: int, target_id: int) -> HouseholdOut:
        owner = self._owner(user_id)
        if target_id == user_id:
            raise BadRequestError("برای رفتن از خانوار، «ترک خانوار» را بزن")
        if self._store.remove_member(owner.household_id, target_id) is None:
            raise NotFoundError("این عضو در خانوار نیست")
        return self._view(owner)

    def leave(self, user_id: int) -> MyHouseholdOut:
        member = self._member(user_id)
        household = self._store.household(member.household_id)
        others = len(self._store.members(member.household_id)) > 1
        if household is not None and household.created_by == user_id and others:
            # The shared data is kept under the creator's account.
            raise BadRequestError("سازندهٔ خانوار تا وقتی عضو دیگری هست نمی‌تواند خارج شود")
        if member.role == "owner":
            if len(self._store.members(member.household_id)) > 1:
                raise BadRequestError("اول مالکیت خانوار را به عضو دیگری بده")
            self._store.delete(member.household_id)
        else:
            self._store.remove_member(member.household_id, user_id)
        return MyHouseholdOut(household=None)

    def _member(self, user_id: int) -> Member:
        member = self._store.membership(user_id)
        if member is None:
            raise NotFoundError("عضو هیچ خانواری نیستی")
        return member

    def _owner(self, user_id: int) -> Member:
        member = self._member(user_id)
        if member.role != "owner":
            raise ForbiddenError("فقط مالک خانوار این کار را می‌کند")
        return member

    def _usable_invite(self, code: str) -> Invite:
        invite = self._store.invite_by_code(normalize_code(code))
        if invite is None:
            raise NotFoundError("این کد دعوت معتبر نیست")
        if not invite.usable(self._clock()):
            raise BadRequestError("این دعوت دیگر معتبر نیست")
        return invite

    def _view(self, me: Member) -> HouseholdOut:
        household: Household | None = self._store.household(me.household_id)
        if household is None:
            raise NotFoundError("عضو هیچ خانواری نیستی")
        members = [
            MemberOut(
                user_id=m.user_id,
                display_name=self._names(m.user_id),
                role=m.role,
                joined_at=m.joined_at,
                is_me=m.user_id == me.user_id,
            )
            for m in self._store.members(household.household_id)
        ]
        my_role = next((m.role for m in members if m.is_me), me.role)
        now = self._clock()
        invites = (
            [_invite_out(i) for i in self._store.invites(household.household_id) if i.usable(now)]
            if my_role == "owner"
            else []
        )
        return HouseholdOut(
            household_id=household.household_id,
            name=household.name,
            my_role=my_role,
            members=members,
            invites=invites,
        )


def _name(value: str) -> str:
    name = " ".join(value.split())
    if len(name) < 2 or len(name) > 80:
        raise BadRequestError("نام خانوار را کامل‌تر بنویس")
    return name


def _invite_out(invite: Invite) -> InviteOut:
    return InviteOut(
        invite_id=invite.invite_id,
        code=invite.code,
        role=invite.role,
        expires_at=invite.expires_at,
        max_uses=invite.max_uses,
        uses=invite.uses,
        join_path=f"/join/{invite.code}",
    )
