"""Sentry error reporting, switched on only when SENTRY_DSN is set.

Request bodies, cookies and auth headers are never sent: send_default_pii is
off and the before_send hook strips the Authorization header as a second guard.
"""

from __future__ import annotations

import logging
from typing import Any

from app.shared.config import APP_VERSION, Settings

logger = logging.getLogger(__name__)

_SENSITIVE_HEADERS = {"authorization", "cookie", "x-api-key"}


def scrub_event(event: dict[str, Any], _hint: dict[str, Any] | None = None) -> dict[str, Any]:
    request = event.get("request")
    if isinstance(request, dict):
        headers = request.get("headers")
        if isinstance(headers, dict):
            for name in list(headers):
                if name.lower() in _SENSITIVE_HEADERS:
                    headers[name] = "[removed]"
        request.pop("data", None)
        request.pop("cookies", None)
    return event


def configure_error_reporting(settings: Settings) -> bool:
    """Start Sentry if a DSN is configured. Returns whether it was started."""
    if not settings.sentry_dsn:
        return False
    try:
        import sentry_sdk
    except ImportError:  # pragma: no cover - dependency is declared
        logger.warning("SENTRY_DSN is set but sentry-sdk is not installed")
        return False
    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.environment,
        release=f"smartpantry-api@{APP_VERSION}",
        traces_sample_rate=settings.sentry_traces_sample_rate,
        send_default_pii=False,
        before_send=scrub_event,
    )
    return True
