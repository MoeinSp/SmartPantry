"""Household routes. Domain errors map to 403 / 404 / 409 / 422 in the app-wide handlers."""

import json

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from app.modules.household.activity import Activity, ActivityFeed
from app.modules.household.schemas import (
    ActivityOut,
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
from app.shared.config import get_settings
from app.shared.tokens import read_user_id
from app.shared.users import current_user, household_reader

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


def _feed(request: Request) -> ActivityFeed:
    return request.app.state.activity


def _out(row: Activity) -> ActivityOut:
    return ActivityOut(
        seq=row.seq, actor_id=row.actor_id, actor_name=row.actor_name,
        area=row.area, action=row.action, text=row.text, at=row.at,
    )


@router.get("/activity", response_model=list[ActivityOut])
def activity(
    request: Request,
    after: int | None = Query(default=None, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    owner: int = Depends(household_reader),
) -> list[ActivityOut]:
    """Newest first; with ``after``, the rows since that seq, oldest first."""
    feed = _feed(request)
    rows = feed.latest(owner, limit) if after is None else feed.since(owner, after, limit)
    return [_out(row) for row in rows]


@router.get("/stream")
def stream(
    request: Request,
    token: str = Query(min_length=8),
    after: int = Query(default=0, ge=0),
    once: bool = Query(default=False),
) -> StreamingResponse:
    """Server-sent events, one ``activity`` event per change in the household.

    EventSource can't send headers, so the token comes in the query string.
    ``once`` closes the stream after the first batch, for clients that poll.
    """
    user_id = read_user_id(token, get_settings().auth_secret)
    if user_id is None or request.app.state.accounts.by_id(user_id) is None:
        raise HTTPException(status_code=401, detail="وارد حساب شو")
    feed = _feed(request)
    households = _service(request)

    def events():
        seq = after
        yield _sse("retry: 2000")
        while True:
            # Re-read each round: joining or leaving changes whose data this is.
            owner, _ = households.data_owner(user_id)
            rows = feed.wait(owner, seq, timeout=15)
            if not rows:
                yield _sse(": keep-alive")
                if once:
                    return
                continue
            for row in rows:
                seq = row.seq
                data = json.dumps(_out(row).model_dump(mode="json"), ensure_ascii=False)
                yield _sse(f"id: {row.seq}", "event: activity", f"data: {data}")
            if once:
                return

    headers = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    return StreamingResponse(events(), media_type="text/event-stream", headers=headers)


def _sse(*lines: str) -> str:
    """One server-sent event: each line ends in a newline, then a blank line."""
    eol = chr(10)
    return "".join(line + eol for line in lines) + eol
