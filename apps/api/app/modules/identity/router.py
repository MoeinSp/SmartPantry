from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from fastapi import Query

from app.modules.identity.prefs import PrefChangeOut, PrefsIn, PrefsOut, PrefsService
from app.modules.identity.phone import SmsUnavailableError, TooSoonError, normalize_phone
from app.modules.identity.service import WRONG_SIGN_IN, IdentityService, NameRequiredError, ProfileOut, SessionOut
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


class PhoneIn(BaseModel):
    phone: str


class PhoneCodeIn(BaseModel):
    phone: str
    code: str
    display_name: str | None = None


class CodeSentOut(BaseModel):
    phone: str
    expires_in: int
    resend_after: int


class AuthOptionsOut(BaseModel):
    sms: bool


class RefreshIn(BaseModel):
    refresh_token: str


class PasswordIn(BaseModel):
    current_password: str
    new_password: str


class ResetIn(BaseModel):
    phone: str
    code: str
    new_password: str


class DeleteAccountIn(BaseModel):
    # The account's password; accounts made by SMS code send confirm="حذف" instead.
    password: str | None = None
    confirm: str | None = None


class ProfileIn(BaseModel):
    display_name: str


def _service(request: Request) -> IdentityService:
    return request.app.state.accounts


def _http(exc: Exception) -> None:
    if isinstance(exc, BadRequestError):
        status = 401 if exc.detail in WRONG_SIGN_IN else 422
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


@router.get("/options", response_model=AuthOptionsOut)
def auth_options(request: Request) -> AuthOptionsOut:
    """Which ways of signing in this server offers."""
    return AuthOptionsOut(sms=_service(request).sms_available)


def _client(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.post("/phone/code", response_model=CodeSentOut)
def send_phone_code(body: PhoneIn, request: Request) -> CodeSentOut:
    """Text a one-time code to a mobile number (sign-in or a new account)."""
    try:
        phone = normalize_phone(body.phone)
    except BadRequestError as exc:
        _http(exc)
        raise
    # Every text costs money: cap sends per client and per number.
    limiter = request.app.state.sms_limiter
    keys = (limiter.key(_client(request), "sms"), limiter.key("any", phone))
    wait = max(limiter.retry_after(key) for key in keys)
    if wait:
        raise HTTPException(
            status_code=429,
            detail="درخواست کد زیاد بود؛ چند دقیقهٔ دیگر دوباره امتحان کن",
            headers={"Retry-After": str(wait)},
        )
    try:
        sent = _service(request).send_code(phone)
    except TooSoonError as exc:
        raise HTTPException(
            status_code=429,
            detail=f"کد فرستاده شد؛ {exc.seconds} ثانیهٔ دیگر می‌توانی دوباره بگیری",
            headers={"Retry-After": str(exc.seconds)},
        ) from exc
    except SmsUnavailableError as exc:
        raise HTTPException(status_code=503, detail="ارسال پیامک انجام نشد؛ کمی بعد دوباره امتحان کن") from exc
    except BadRequestError as exc:
        _http(exc)
        raise
    for key in keys:
        limiter.fail(key)
    return CodeSentOut(phone=sent.phone, expires_in=sent.expires_in, resend_after=sent.resend_after)


@router.post("/phone/verify", response_model=SessionOut)
def verify_phone_code(body: PhoneCodeIn, request: Request) -> SessionOut:
    """Sign in with the texted code. A number with no account yet answers 409
    `name_required`; sending the same code again with a name creates it."""
    try:
        return _service(request).verify_code(body.phone, body.code, body.display_name)
    except NameRequiredError as exc:
        raise HTTPException(status_code=409, detail="name_required") from exc
    except (BadRequestError, ConflictError) as exc:
        _http(exc)
        raise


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


@router.post("/password/reset", response_model=SessionOut)
def reset_password(body: ResetIn, request: Request) -> SessionOut:
    """Forgotten password: the code from POST /phone/code, and a new password."""
    try:
        return _service(request).reset_password(body.phone, body.code, body.new_password)
    except (BadRequestError, ConflictError) as exc:
        _http(exc)
        raise


@router.post("/me/delete")
def delete_account(body: DeleteAccountIn, request: Request, user_id: int = Depends(current_user)) -> dict:
    """Close the signed-in account for good, with its stock, recipes and purchases."""
    try:
        _service(request).delete_account(user_id, body.password, body.confirm)
    except (BadRequestError, ConflictError) as exc:
        _http(exc)
        raise
    return {"ok": True}
