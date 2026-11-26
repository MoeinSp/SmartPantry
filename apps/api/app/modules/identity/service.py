import re

import psycopg
from pydantic import BaseModel

from app.modules.identity.contracts import Account
from app.shared.config import get_settings
from app.shared.errors import BadRequestError, ConflictError
from app.shared.passwords import hash_password, verify_password
from app.shared.tokens import issue_token

_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class ProfileOut(BaseModel):
    user_id: int
    email: str
    display_name: str


class SessionOut(ProfileOut):
    access_token: str
    token_type: str = "bearer"
    refresh_token: str | None = None
    expires_in: int | None = None


class IdentityService:
    def __init__(self, accounts, refresh=None) -> None:
        self._accounts = accounts
        self._refresh = refresh

    def _session(self, account: Account) -> SessionOut:
        settings = get_settings()
        ttl = settings.access_token_minutes * 60
        return SessionOut(
            user_id=account.user_id,
            email=account.email,
            display_name=account.display_name,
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
            user_id=account.user_id,
            email=account.email,
            display_name=account.display_name,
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

    def login(self, email: str, password: str) -> SessionOut:
        account = self._accounts.by_email(_email(email))
        if account is None or not verify_password(password, account.password_hash):
            raise BadRequestError("ایمیل یا رمز نادرست است")
        return self._session(account)

    def rename(self, user_id: int, display_name: str) -> ProfileOut:
        account = self._accounts.by_id(user_id)
        if account is None:
            raise BadRequestError("وارد حساب شو")
        return _profile(self._accounts.update_profile(user_id, _name(display_name)))

    def change_password(self, user_id: int, current_password: str, new_password: str) -> None:
        account = self._accounts.by_id(user_id)
        if account is None or not verify_password(current_password, account.password_hash):
            raise BadRequestError("ایمیل یا رمز نادرست است")
        self._accounts.update_password(user_id, hash_password(_password(new_password)))
        # A new password ends every other session's ability to refresh.
        if self._refresh is not None:
            self._refresh.revoke_user(user_id)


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
    return ProfileOut(user_id=account.user_id, email=account.email, display_name=account.display_name)

