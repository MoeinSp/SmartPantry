import re

import psycopg
from pydantic import BaseModel

from app.modules.identity.contracts import NO_PASSWORD, Account
from app.modules.identity.phone import CodeSent, PhoneCodes, looks_like_phone, normalize_phone
from app.shared.config import get_settings
from app.shared.errors import BadRequestError, ConflictError
from app.shared.passwords import hash_password, verify_password
from app.shared.tokens import issue_token

_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

WRONG_EMAIL = "ایمیل یا رمز نادرست است"
WRONG_PHONE = "شماره یا رمز نادرست است"
WRONG_SIGN_IN = (WRONG_EMAIL, WRONG_PHONE)
# Not a sign-in failure: the app must not treat it as an ended session.
WRONG_PASSWORD = "رمز درست نیست"
DELETE_WORD = "حذف"


class NameRequiredError(Exception):
    """A right code for a number with no account yet: the app asks for a name."""


class ProfileOut(BaseModel):
    user_id: int
    email: str | None
    display_name: str
    phone: str | None = None
    has_password: bool = True
    is_admin: bool = False


class SessionOut(ProfileOut):
    access_token: str
    token_type: str = "bearer"
    refresh_token: str | None = None
    expires_in: int | None = None


class IdentityService:
    def __init__(self, accounts, refresh=None, phone_codes: PhoneCodes | None = None) -> None:
        self._accounts = accounts
        self._refresh = refresh
        self._phone_codes = phone_codes

    @property
    def sms_available(self) -> bool:
        return self._phone_codes is not None and self._phone_codes.available

    def _session(self, account: Account) -> SessionOut:
        settings = get_settings()
        ttl = settings.access_token_minutes * 60
        return SessionOut(
            **_profile(account).model_dump(),
            access_token=issue_token(account.user_id, settings.auth_secret, ttl_seconds=ttl),
            refresh_token=None if self._refresh is None else self._refresh.issue(account.user_id),
            expires_in=ttl,
        )

    def refresh(self, refresh_token: str) -> SessionOut:
        if self._refresh is None:
            raise BadRequestError("نشست منقضی شده؛ دوباره وارد شو")
        user_id, next_token = self._refresh.rotate(refresh_token)
        account = self._accounts.by_id(user_id)
        if account is None:
            raise BadRequestError("نشست منقضی شده؛ دوباره وارد شو")
        settings = get_settings()
        ttl = settings.access_token_minutes * 60
        return SessionOut(
            **_profile(account).model_dump(),
            access_token=issue_token(account.user_id, settings.auth_secret, ttl_seconds=ttl),
            refresh_token=next_token,
            expires_in=ttl,
        )

    def logout(self, refresh_token: str) -> None:
        if self._refresh is not None:
            self._refresh.revoke(refresh_token)

    def by_id(self, user_id: int) -> Account | None:
        return self._accounts.by_id(user_id)

    def me(self, user_id: int) -> ProfileOut:
        account = self._accounts.by_id(user_id)
        if account is None:
            raise BadRequestError("وارد حساب شو")
        return _profile(account)

    def register(self, email: str, password: str, display_name: str) -> SessionOut:
        normalized = _email(email)
        secret = _password(password)
        name = _name(display_name)
        if self._accounts.by_email(normalized) is not None:
            raise ConflictError("این ایمیل قبلاً ثبت شده")
        try:
            account = self._accounts.create(normalized, hash_password(secret), name)
        except psycopg.errors.UniqueViolation as exc:
            raise ConflictError("این ایمیل قبلاً ثبت شده") from exc
        return self._session(account)

    def login(self, identifier: str, password: str) -> SessionOut:
        """Email or mobile number, and a password."""
        if "@" not in identifier and looks_like_phone(identifier):
            account = self._accounts.by_phone(normalize_phone(identifier))
            wrong = WRONG_PHONE
        else:
            account = self._accounts.by_email(_email(identifier))
            wrong = WRONG_EMAIL
        if account is None or not verify_password(password, account.password_hash):
            raise BadRequestError(wrong)
        return self._session(account)

    # ---- mobile number + SMS code ----

    def _codes(self) -> PhoneCodes:
        if self._phone_codes is None:
            raise BadRequestError("ورود با پیامک فعلاً در دسترس نیست")
        return self._phone_codes

    def send_code(self, phone: str) -> CodeSent:
        return self._codes().send(phone)

    def verify_code(self, phone: str, code: str, display_name: str | None = None) -> SessionOut:
        codes = self._codes()
        number = codes.check(phone, code)
        account = self._accounts.by_phone(number)
        if account is None:
            if not display_name or not display_name.strip():
                # The code stays valid: the app asks for a name and sends it again.
                raise NameRequiredError()
            name = _name(display_name)
            try:
                account = self._accounts.create(None, NO_PASSWORD, name, number)
            except psycopg.errors.UniqueViolation:
                account = self._accounts.by_phone(number)
                if account is None:
                    raise
        codes.spend(number)
        return self._session(account)

    def rename(self, user_id: int, display_name: str) -> ProfileOut:
        account = self._accounts.by_id(user_id)
        if account is None:
            raise BadRequestError("وارد حساب شو")
        return _profile(self._accounts.update_profile(user_id, _name(display_name)))

    def change_password(self, user_id: int, current_password: str, new_password: str) -> None:
        account = self._accounts.by_id(user_id)
        if account is None:
            raise BadRequestError(WRONG_EMAIL)
        # An account made by SMS code has no password yet: it sets the first one.
        if account.has_password and not verify_password(current_password, account.password_hash):
            raise BadRequestError(WRONG_EMAIL)
        self._accounts.update_password(user_id, hash_password(_password(new_password)))
        # A new password ends every other session's ability to refresh.
        if self._refresh is not None:
            self._refresh.revoke_user(user_id)

    # ---- forgotten password and closing the account ----

    def reset_password(self, phone: str, code: str, new_password: str) -> SessionOut:
        """A texted code proves the number; the account gets a new password and is signed in."""
        codes = self._codes()
        secret = _password(new_password)
        number = codes.check(phone, code)
        account = self._accounts.by_phone(number)
        if account is None:
            raise BadRequestError("حسابی با این شماره نیست؛ با همین شماره ثبت‌نام کن")
        self._accounts.update_password(account.user_id, hash_password(secret))
        codes.spend(number)
        # Whoever knew the old password loses their sessions.
        if self._refresh is not None:
            self._refresh.revoke_user(account.user_id)
        return self._session(self._accounts.by_id(account.user_id) or account)

    def delete_account(self, user_id: int, password: str | None, confirm: str | None) -> None:
        """The user closes their own account, with everything it owns.

        An account with a password confirms with it; one made by SMS code (no
        password) types the word «حذف»."""
        account = self._accounts.by_id(user_id)
        if account is None:
            raise BadRequestError("وارد حساب شو")
        if account.has_password:
            if not password or not verify_password(password, account.password_hash):
                raise BadRequestError(WRONG_PASSWORD)
        elif (confirm or "").strip() != DELETE_WORD:
            raise BadRequestError(f"برای تأیید، کلمهٔ «{DELETE_WORD}» را بنویس")
        if self._refresh is not None:
            self._refresh.revoke_user(user_id)
        self._accounts.delete(user_id)


def _email(value: str) -> str:
    email = value.strip().lower()
    if not _EMAIL.fullmatch(email) or len(email) > 255:
        raise BadRequestError("ایمیل معتبر نیست")
    return email


def _password(value: str) -> str:
    if len(value) < 8 or len(value) > 72 or value.strip() == "":
        raise BadRequestError("رمز باید حداقل ۸ نویسه باشد")
    return value


def _name(value: str) -> str:
    name = " ".join(value.split())
    if len(name) < 2 or len(name) > 80:
        raise BadRequestError("نام را کامل‌تر بنویس")
    return name


def _profile(account: Account) -> ProfileOut:
    return ProfileOut(
        user_id=account.user_id,
        email=account.email,
        display_name=account.display_name,
        phone=account.phone,
        has_password=account.has_password,
        is_admin=account.is_admin,
    )

