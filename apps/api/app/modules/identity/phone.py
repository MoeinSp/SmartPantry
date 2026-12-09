"""Sign-in with a mobile number and a one-time code sent by SMS.

Only a SHA-256 of each code is kept. A code lives two minutes, allows five
wrong guesses, and a new one can be asked for after a minute. Sending goes
through an `SmsSender`: SMS.ir in production, a log line in development.
"""

import hashlib
import json
import logging
import re
import secrets
import threading
import time
import urllib.error
import urllib.request
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Protocol

import psycopg

from app.shared.db import connect
from app.shared.errors import BadRequestError

log = logging.getLogger("smartpantry")

CODE_TTL_SECONDS = 120
RESEND_AFTER_SECONDS = 60
MAX_ATTEMPTS = 5
CODE_DIGITS = 5

_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_MOBILE = re.compile(r"^09\d{9}$")


def normalize_phone(value: str) -> str:
    """09xxxxxxxxx from the ways people write an Iranian mobile number."""
    digits = re.sub(r"[\s\-()]", "", value.translate(_DIGITS))
    if digits.startswith("+98"):
        digits = "0" + digits[3:]
    elif digits.startswith("0098"):
        digits = "0" + digits[4:]
    elif digits.startswith("98") and len(digits) == 12:
        digits = "0" + digits[2:]
    elif digits.startswith("9") and len(digits) == 10:
        digits = "0" + digits
    if not _MOBILE.fullmatch(digits):
        raise BadRequestError("شمارهٔ موبایل معتبر نیست")
    return digits


def looks_like_phone(value: str) -> bool:
    try:
        normalize_phone(value)
    except BadRequestError:
        return False
    return True


def code_hash(phone: str, code: str) -> str:
    return hashlib.sha256(f"{phone}:{code}".encode()).hexdigest()


class TooSoonError(Exception):
    def __init__(self, seconds: int) -> None:
        super().__init__(seconds)
        self.seconds = seconds


class SmsUnavailableError(Exception):
    """Sending failed or SMS is not configured on this server."""


# ---- stored codes -----------------------------------------------------------


@dataclass(frozen=True)
class StoredCode:
    phone: str
    code_hash: str
    expires_at: float
    sent_at: float
    attempts: int


class MemoryPhoneCodes:
    def __init__(self) -> None:
        self._rows: dict[str, StoredCode] = {}
        self._lock = threading.Lock()

    def get(self, phone: str) -> StoredCode | None:
        return self._rows.get(phone)

    def put(self, phone: str, hashed: str, expires_at: float, sent_at: float) -> None:
        with self._lock:
            self._rows[phone] = StoredCode(phone, hashed, expires_at, sent_at, 0)

    def bump(self, phone: str) -> None:
        with self._lock:
            row = self._rows.get(phone)
            if row is not None:
                self._rows[phone] = StoredCode(row.phone, row.code_hash, row.expires_at, row.sent_at, row.attempts + 1)

    def drop(self, phone: str) -> None:
        with self._lock:
            self._rows.pop(phone, None)


class PostgresPhoneCodes:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def get(self, phone: str) -> StoredCode | None:
        query = """
            SELECT phone, code_hash, expires_at, sent_at, attempts
            FROM identity.phone_codes WHERE phone = %(phone)s
        """
        with self._connect() as conn:
            row = conn.execute(query, {"phone": phone}).fetchone()
        if row is None:
            return None
        return StoredCode(row["phone"], row["code_hash"], row["expires_at"].timestamp(), row["sent_at"].timestamp(), row["attempts"])

    def put(self, phone: str, hashed: str, expires_at: float, sent_at: float) -> None:
        query = """
            INSERT INTO identity.phone_codes (phone, code_hash, expires_at, sent_at, attempts)
            VALUES (%(phone)s, %(hash)s, %(expires)s, %(sent)s, 0)
            ON CONFLICT (phone) DO UPDATE
            SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at,
                sent_at = EXCLUDED.sent_at, attempts = 0
        """
        params = {
            "phone": phone,
            "hash": hashed,
            "expires": datetime.fromtimestamp(expires_at, UTC),
            "sent": datetime.fromtimestamp(sent_at, UTC),
        }
        with self._connect() as conn:
            conn.execute(query, params)

    def bump(self, phone: str) -> None:
        with self._connect() as conn:
            conn.execute("UPDATE identity.phone_codes SET attempts = attempts + 1 WHERE phone = %(phone)s", {"phone": phone})

    def drop(self, phone: str) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM identity.phone_codes WHERE phone = %(phone)s", {"phone": phone})

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


# ---- senders ------------------------------------------------------------------


class SmsSender(Protocol):
    available: bool

    def send_code(self, phone: str, code: str) -> None: ...


class LogSmsSender:
    """Development and tests: the code goes to the log, and `sent` keeps it."""

    available = True

    def __init__(self) -> None:
        self.sent: list[tuple[str, str]] = []

    def send_code(self, phone: str, code: str) -> None:
        self.sent.append((phone, code))
        log.info("sms code for ...%s: %s (development sender)", phone[-4:], code)


class DisabledSmsSender:
    available = False

    def send_code(self, phone: str, code: str) -> None:
        raise SmsUnavailableError("sms is not configured")


class SmsIrSender:
    """SMS.ir verify API: a pre-approved template with one code parameter.

    SMS.ir only sends through an approved template, so `available` asks SMS.ir
    for the template's status (2 = approved) and remembers the answer: an
    approved template for an hour, anything else for five minutes. Sign-in by
    SMS then turns itself on once SMS.ir approves the template.
    """

    URL = "https://api.sms.ir/v1/send/verify"
    TEMPLATES_URL = "https://api.sms.ir/v1/templates"
    APPROVED = 2

    def __init__(
        self,
        api_key: str,
        template_id: int,
        parameter: str = "CODE",
        timeout: float = 10.0,
        clock=time.monotonic,
    ) -> None:
        self._api_key = api_key
        self._template_id = template_id
        self._parameter = parameter
        self._timeout = timeout
        self._clock = clock
        self._approved: bool | None = None
        self._checked_at = 0.0
        self._lock = threading.Lock()

    @property
    def available(self) -> bool:
        with self._lock:
            ttl = 3600 if self._approved else 300
            if self._approved is None or self._clock() - self._checked_at >= ttl:
                self._approved = self._template_approved()
                self._checked_at = self._clock()
            return bool(self._approved)

    def _template_approved(self) -> bool:
        request = urllib.request.Request(
            self.TEMPLATES_URL, headers={"X-API-KEY": self._api_key, "Accept": "application/json"}
        )
        try:
            with urllib.request.urlopen(request, timeout=5) as response:  # noqa: S310 (fixed https URL)
                answer = json.loads(response.read().decode("utf-8") or "{}")
        except (urllib.error.URLError, TimeoutError, ValueError) as exc:
            log.warning("sms.ir template check failed: %s", type(exc).__name__)
            # Unknown: keep the last answer rather than flip sign-in off on a blip.
            return bool(self._approved)
        for template in answer.get("data") or []:
            if template.get("id") == self._template_id:
                approved = template.get("status") == self.APPROVED
                if not approved:
                    log.info("sms.ir template %s not approved yet (status %s)", self._template_id, template.get("status"))
                return approved
        log.warning("sms.ir template %s not found", self._template_id)
        return False

    def send_code(self, phone: str, code: str) -> None:
        body = json.dumps(
            {"mobile": phone, "templateId": self._template_id, "parameters": [{"name": self._parameter, "value": code}]}
        ).encode()
        request = urllib.request.Request(
            self.URL,
            data=body,
            method="POST",
            headers={"X-API-KEY": self._api_key, "Content-Type": "application/json", "Accept": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=self._timeout) as response:  # noqa: S310 (fixed https URL)
                answer = json.loads(response.read().decode("utf-8") or "{}")
        except (urllib.error.URLError, TimeoutError, ValueError) as exc:
            log.warning("sms.ir send failed: %s", type(exc).__name__)
            raise SmsUnavailableError("sms.ir request failed") from exc
        if answer.get("status") != 1:
            log.warning("sms.ir refused: status=%s message=%s", answer.get("status"), answer.get("message"))
            raise SmsUnavailableError("sms.ir refused the message")


# ---- the flow -----------------------------------------------------------------


@dataclass(frozen=True)
class CodeSent:
    phone: str
    expires_in: int
    resend_after: int


class PhoneCodes:
    def __init__(self, store, sender: SmsSender, clock=time.time) -> None:
        self._store = store
        self._sender = sender
        self._clock = clock

    @property
    def available(self) -> bool:
        return self._sender.available

    def send(self, raw_phone: str) -> CodeSent:
        phone = normalize_phone(raw_phone)
        now = self._clock()
        current = self._store.get(phone)
        if current is not None and now - current.sent_at < RESEND_AFTER_SECONDS:
            raise TooSoonError(int(RESEND_AFTER_SECONDS - (now - current.sent_at)) + 1)
        code = "".join(secrets.choice("0123456789") for _ in range(CODE_DIGITS))
        self._store.put(phone, code_hash(phone, code), now + CODE_TTL_SECONDS, now)
        try:
            self._sender.send_code(phone, code)
        except SmsUnavailableError:
            self._store.drop(phone)
            raise
        return CodeSent(phone, CODE_TTL_SECONDS, RESEND_AFTER_SECONDS)

    def check(self, raw_phone: str, code: str) -> str:
        """The normalized phone when the code is right; the code stays usable
        until `spend` so a new user can still add a name."""
        phone = normalize_phone(raw_phone)
        entry = self._store.get(phone)
        if entry is None or entry.expires_at <= self._clock() or entry.attempts >= MAX_ATTEMPTS:
            if entry is not None:
                self._store.drop(phone)
            raise BadRequestError("کد منقضی شده؛ دوباره کد بگیر")
        given = code.translate(_DIGITS).strip()
        if not secrets.compare_digest(code_hash(phone, given), entry.code_hash):
            self._store.bump(phone)
            raise BadRequestError("کد نادرست است")
        return phone

    def spend(self, phone: str) -> None:
        self._store.drop(phone)
