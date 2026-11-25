"""Household routes. Domain errors map to 403 / 404 / 409 / 422 in the app-wide handlers."""

from fastapi import APIRouter, Depends, Request

from app.modules.household.schemas import (
    HouseholdIn,
    HouseholdOut,
    InviteIn,
    InviteOut,
    InvitePreviewOut,
    JoinIn,
    MyHouseholdOut,
    RolePatch,
)
from app.modules.household.service import HouseholdService
from app.shared.module_routes import attach_boundary
from app.shared.users import current_user

router = APIRouter()
attach_boundary(router, "household")


def _service(request: Request) -> HouseholdService:
    return request.app.state.household


@router.get("", response_model=MyHouseholdOut)
def mine(request: Request, user_id: int = Depends(current_user)) -> MyHouseholdOut:
    return _service(request).mine(user_id)


@router.post("", response_model=HouseholdOut, status_code=201)
def create(request: Request, body: HouseholdIn, user_id: int = Depends(current_user)) -> HouseholdOut:
    return _service(request).create(user_id, body)


@router.patch("", response_model=HouseholdOut)
def rename(request: Request, body: HouseholdIn, user_id: int = Depends(current_user)) -> HouseholdOut:
    return _service(request).rename(user_id, body)


@router.post("/invites", response_model=InviteOut, status_code=201)
def invite(request: Request, body: InviteIn, user_id: int = Depends(current_user)) -> InviteOut:
    return _service(request).invite(user_id, body)


@router.get("/invites/{code}", response_model=InvitePreviewOut)
def preview(request: Request, code: str, _: int = Depends(current_user)) -> InvitePreviewOut:
    return _service(request).preview(code)


@router.delete("/invites/{invite_id}", response_model=InviteOut)
def revoke(request: Request, invite_id: int, user_id: int = Depends(current_user)) -> InviteOut:
    return _service(request).revoke(user_id, invite_id)


@router.post("/join", response_model=HouseholdOut)
def join(request: Request, body: JoinIn, user_id: int = Depends(current_user)) -> HouseholdOut:
    return _service(request).join(user_id, body)


@router.post("/leave", response_model=MyHouseholdOut)
def leave(request: Request, user_id: int = Depends(current_user)) -> MyHouseholdOut:
    return _service(request).leave(user_id)


@router.patch("/members/{member_id}", response_model=HouseholdOut)
def set_role(request: Request, member_id: int, body: RolePatch, user_id: int = Depends(current_user)) -> HouseholdOut:
    return _service(request).set_role(user_id, member_id, body)


@router.delete("/members/{member_id}", response_model=HouseholdOut)
def remove(request: Request, member_id: int, user_id: int = Depends(current_user)) -> HouseholdOut:
    return _service(request).remove(user_id, member_id)
