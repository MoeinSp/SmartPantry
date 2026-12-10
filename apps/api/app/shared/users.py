from fastapi import Depends, Header, HTTPException, Request

from app.shared.config import get_settings
from app.shared.passwords import hash_password
from app.shared.tokens import read_user_id

DEMO_USER_ID = 1
DEMO_EMAIL = "demo@smartpantry.local"
DEMO_NAME = "کاربر نمونه"
DEMO_PASSWORD = "demo-pantry"
DEMO_PASSWORD_HASH = hash_password(DEMO_PASSWORD, b"smartpantrydemo")


def current_user(request: Request, authorization: str | None = Header(default=None)) -> int:
    token = _bearer(authorization)
    user_id = None if token is None else read_user_id(token, get_settings().auth_secret)
    if user_id is None or request.app.state.accounts.by_id(user_id) is None:
        raise HTTPException(status_code=401, detail="وارد حساب شو")
    return user_id


def optional_user(request: Request, authorization: str | None = Header(default=None)) -> int | None:
    """The signed-in user, or None for an anonymous request. Never raises."""
    token = _bearer(authorization)
    user_id = None if token is None else read_user_id(token, get_settings().auth_secret)
    if user_id is None or request.app.state.accounts.by_id(user_id) is None:
        return None
    return user_id


def _bearer(authorization: str | None) -> str | None:
    if authorization is None:
        return None
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        return None
    return token.strip()


def admin_user(request: Request, user_id: int = Depends(current_user)) -> int:
    """The signed-in user, who must be marked is_admin (the admin panel's routes)."""
    return request.app.state.admin.require_admin(user_id)


def household_reader(request: Request, user_id: int = Depends(current_user)) -> int:
    """The id the user's shared data is kept under: the household's, if any."""
    return _data_owner(request, user_id)[0]


def household_writer(request: Request, user_id: int = Depends(current_user)) -> int:
    """Like household_reader, but read-only guests are refused."""
    owner, role = _data_owner(request, user_id)
    if role == "guest":
        raise HTTPException(status_code=403, detail="مهمان خانوار فقط می‌تواند ببیند")
    return owner


def _data_owner(request: Request, user_id: int) -> tuple[int, str | None]:
    households = getattr(request.app.state, "household", None)
    if households is None:
        return user_id, None
    return households.data_owner(user_id)
