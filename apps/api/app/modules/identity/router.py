from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from fastapi import Query

from app.modules.identity.prefs import PrefChangeOut, PrefsIn, PrefsOut, PrefsService
from app.modules.identity.service import IdentityService, ProfileOut, SessionOut
from app.shared.errors import BadRequestError, ConflictError
from app.shared.module_routes import attach_boundary
from app.shared.users import current_user

router = APIRouter()
attach_boundary(router, "identity")


class RegisterIn(BaseModel):
    email: str
    password: str
    display_name: str


class LoginIn(BaseModel):
    email: str
    password: str


class RefreshIn(BaseModel):
    refresh_token: str


class PasswordIn(BaseModel):
    current_password: str
    new_password: str


class ProfileIn(BaseModel):
    display_name: str


def _service(request: Request) -> IdentityService:
    return request.app.state.accounts


def _http(exc: Exception) -> None:
    if isinstance(exc, BadRequestError):
        status = 401 if exc.detail == "ایمیل یا رمز نادرست است" else 422
        raise HTTPException(status_code=status, detail=exc.detail) from exc
    if isinstance(exc, ConflictError):
        raise HTTPException(status_code=409, detail=exc.detail) from exc
    raise exc


@router.post("/register", response_model=SessionOut)
def register(body: RegisterIn, request: Request) -> SessionOut:
    try:
        return _service(request).register(body.email, body.password, body.display_name)
    except (BadRequestError, ConflictError) as exc:
        _http(exc)
        raise


@router.post("/login", response_model=SessionOut)
def login(body: LoginIn, request: Request) -> SessionOut:
    limiter = request.app.state.login_limiter
    key = limiter.key(request.client.host if request.client else "unknown", body.email)
    wait = limiter.retry_after(key)
    if wait:
        raise HTTPException(
            status_code=429,
            detail="تلاش زیاد برای ورود؛ چند دقیقهٔ دیگر دوباره امتحان کن",
            headers={"Retry-After": str(wait)},
        )
    try:
        session = _service(request).login(body.email, body.password)
    except (BadRequestError, ConflictError) as exc:
        limiter.fail(key)
        _http(exc)
        raise
    limiter.succeed(key)
    return session


@router.post("/refresh", response_model=SessionOut)
def refresh(body: RefreshIn, request: Request) -> SessionOut:
    try:
        return _service(request).refresh(body.refresh_token)
    except BadRequestError as exc:
        raise HTTPException(status_code=401, detail=exc.detail) from exc


@router.post("/logout")
def logout(body: RefreshIn, request: Request) -> dict:
    _service(request).logout(body.refresh_token)
    return {"ok": True}


@router.get("/me", response_model=ProfileOut)
def me(request: Request, user_id: int = Depends(current_user)) -> ProfileOut:
    return _service(request).me(user_id)


@router.patch("/me", response_model=ProfileOut)
def rename(body: ProfileIn, request: Request, user_id: int = Depends(current_user)) -> ProfileOut:
    try:
        return _service(request).rename(user_id, body.display_name)
    except (BadRequestError, ConflictError) as exc:
        _http(exc)
        raise


@router.post("/password")
def change_password(body: PasswordIn, request: Request, user_id: int = Depends(current_user)) -> dict:
    try:
        _service(request).change_password(user_id, body.current_password, body.new_password)
    except (BadRequestError, ConflictError) as exc:
        _http(exc)
        raise
    return {"ok": True}


def _prefs(request: Request) -> PrefsService:
    return request.app.state.prefs


@router.get("/prefs", response_model=PrefsOut)
def read_prefs(request: Request, user_id: int = Depends(current_user)) -> PrefsOut:
    return _prefs(request).get(user_id)


@router.patch("/prefs", response_model=PrefsOut)
def write_prefs(body: PrefsIn, request: Request, user_id: int = Depends(current_user)) -> PrefsOut:
    try:
        return _prefs(request).write(user_id, body)
    except (BadRequestError, ConflictError) as exc:
        _http(exc)
        raise


@router.get("/prefs/changes", response_model=list[PrefChangeOut])
def pref_changes(
    request: Request,
    user_id: int = Depends(current_user),
    limit: int = Query(default=20, ge=1, le=100),
) -> list[PrefChangeOut]:
    return _prefs(request).changes(user_id, limit)
