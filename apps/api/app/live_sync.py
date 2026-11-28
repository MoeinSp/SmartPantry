"""Live sync: every successful change to shared data becomes an activity row.

A middleware watches writes to the shared modules. After a write succeeds it
records who did what under the household's data owner, and the feed wakes
any SSE streams the other members have open.
"""

import re
from datetime import datetime, timezone

from fastapi import FastAPI, Request

from app.modules.household.activity import ActivityFeed
from app.shared.config import get_settings
from app.shared.tokens import read_user_id

_WRITES = {"POST", "PUT", "PATCH", "DELETE"}

# (path pattern, area, Persian text after the actor's name). First match wins.
_RULES: tuple[tuple[re.Pattern[str], str, str | None], ...] = tuple(
    (re.compile(pattern), area, text)
    for pattern, area, text in (
        (r"^/api/assistant/(chat|proposals/[^/]+/reject)$", "assistant", None),
        (r"^/api/assistant/proposals/[^/]+/confirm$", "assistant", "یک پیشنهاد دستیار را اجرا کرد"),
        (r"^/api/recipes/\d+/cook$", "recipes", "غذا پخت و مواد از موجودی کم شد"),
        (r"^/api/recipes/cooks/\d+/undo$", "recipes", "یک پخت را برگرداند"),
        (r"^/api/recipes/\d+/meta$", "recipes", None),  # favorites and ratings are personal
        (r"^/api/recipes", "recipes", "دستورهای خانوار را تغییر داد"),
        (r"^/api/pantry/cooks$", "pantry", "از موجودی مصرف کرد"),
        (r"^/api/pantry/batches/\d+/discard$", "pantry", "چیزی را دور ریخت"),
        (r"^/api/pantry", "pantry", "موجودی را به‌روز کرد"),
        (r"^/api/shopping/lists/\d+/checkout|^/api/shopping/purchases", "shopping", "خرید را ثبت کرد"),
        (r"^/api/shopping", "shopping", "لیست خرید را تغییر داد"),
        (r"^/api/planner", "planner", "برنامهٔ هفته را تغییر داد"),
    )
)


def describe(method: str, path: str) -> tuple[str, str] | None:
    """The area and text for a write, or None when it isn't shared activity."""
    if method not in _WRITES:
        return None
    for pattern, area, text in _RULES:
        if pattern.search(path):
            return None if text is None else (area, text)
    return None


def install_live_sync(app: FastAPI, feed: ActivityFeed) -> None:
    @app.middleware("http")
    async def record_activity(request: Request, call_next):
        response = await call_next(request)
        found = describe(request.method, request.url.path)
        if found is None or response.status_code >= 400:
            return response
        user_id = _user(request)
        households = getattr(request.app.state, "household", None)
        if user_id is None or households is None:
            return response
        owner, _ = households.data_owner(user_id)
        account = request.app.state.accounts.by_id(user_id)
        name = account.display_name if account is not None else "کاربر"
        area, text = found
        feed.publish(owner, user_id, name, area, request.method.lower(), f"{name} {text}", datetime.now(timezone.utc))
        return response


def _user(request: Request) -> int | None:
    scheme, _, token = (request.headers.get("authorization") or "").partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        return None
    return read_user_id(token.strip(), get_settings().auth_secret)
