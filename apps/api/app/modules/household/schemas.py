from datetime import datetime

from pydantic import BaseModel, Field

from app.modules.household.contracts import InviteRole, Role


class MemberOut(BaseModel):
    user_id: int
    display_name: str
    role: str
    joined_at: datetime
    is_me: bool


class InviteOut(BaseModel):
    invite_id: int
    code: str
    role: str
    expires_at: datetime
    max_uses: int
    uses: int
    # The app turns this into a share link; the code alone works too.
    join_path: str


class HouseholdOut(BaseModel):
    household_id: int
    name: str
    my_role: str
    members: list[MemberOut]
    # Active invites, shown to the owner only.
    invites: list[InviteOut] = []


class MyHouseholdOut(BaseModel):
    household: HouseholdOut | None


class InvitePreviewOut(BaseModel):
    household_name: str
    role: str
    member_count: int
    expires_at: datetime


class HouseholdIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class InviteIn(BaseModel):
    role: InviteRole = "member"
    max_uses: int = Field(default=1, ge=1, le=20)
    days: int = Field(default=7, ge=1, le=30)


class JoinIn(BaseModel):
    code: str = Field(min_length=4, max_length=32)


class RolePatch(BaseModel):
    # "owner" hands ownership over; the current owner becomes a member.
    role: Role


class ActivityOut(BaseModel):
    seq: int
    actor_id: int
    actor_name: str
    area: str
    action: str
    text: str
    at: datetime
