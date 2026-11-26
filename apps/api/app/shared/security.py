"""Login throttling and security response headers."""

import threading
import time
from collections import deque

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response


class LoginLimiter:
    """Sliding-window limit on failed sign-ins per (client, email).

    Kept in memory per process: enough to stop password guessing against one
    instance; a shared store is needed once the API runs on several replicas.
    """

    def __init__(self, max_failures: int = 5, window_seconds: float = 300.0, clock=time.monotonic) -> None:
        self.max_failures = max_failures
        self.window = window_seconds
        self._clock = clock
        self._failures: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    @staticmethod
    def key(client: str, email: str) -> str:
        return f"{client}|{email.strip().lower()}"

    def _recent(self, key: str) -> deque[float]:
        now = self._clock()
        stamps = self._failures.setdefault(key, deque())
        while stamps and now - stamps[0] >= self.window:
            stamps.popleft()
        return stamps

    def retry_after(self, key: str) -> int:
        """Seconds until the next attempt is allowed; 0 when it is allowed now."""
        with self._lock:
            stamps = self._recent(key)
            if len(stamps) < self.max_failures:
                return 0
            return max(1, int(self.window - (self._clock() - stamps[0])) + 1)

    def fail(self, key: str) -> None:
        with self._lock:
            self._recent(key).append(self._clock())

    def succeed(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)


SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    # A JSON API: nothing it returns should load scripts, frames or styles.
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
}

# The interactive docs need their own scripts and styles.
_DOC_PATHS = ("/docs", "/redoc", "/openapi.json")


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, hsts: bool = False) -> None:
        super().__init__(app)
        self.hsts = hsts

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        response = await call_next(request)
        for name, value in SECURITY_HEADERS.items():
            if name == "Content-Security-Policy" and request.url.path.startswith(_DOC_PATHS):
                continue
            response.headers.setdefault(name, value)
        if self.hsts:
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return response
