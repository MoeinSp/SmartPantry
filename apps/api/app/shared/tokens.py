import hashlib
import hmac
import time

_TTL_SECONDS = 60 * 60 * 24 * 30


def issue_token(user_id: int, secret: str, now: int | None = None, ttl_seconds: int = _TTL_SECONDS) -> str:
    exp = (int(time.time()) if now is None else now) + ttl_seconds
    payload = f"{user_id}.{exp}"
    signature = hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{payload}.{signature}"


def read_user_id(token: str, secret: str, now: int | None = None) -> int | None:
    try:
        user_text, exp_text, signature = token.split(".")
        payload = f"{user_text}.{exp_text}"
        expected = hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, signature):
            return None
        if int(exp_text) <= (int(time.time()) if now is None else now):
            return None
        user_id = int(user_text)
    except (TypeError, ValueError):
        return None
    if user_id < 1:
        return None
    return user_id
