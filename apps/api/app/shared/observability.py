"""Structured logging and per-request ids.

Every request gets an id (taken from X-Request-ID or generated) that is echoed
in the response header, attached to every log line, and put in error bodies so
a user report can be matched to a server log.
"""

import json
import logging
import threading
import time
import uuid
from contextvars import ContextVar

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

REQUEST_ID_HEADER = "X-Request-ID"
_request_id: ContextVar[str] = ContextVar("request_id", default="-")

logger = logging.getLogger("smartpantry")


def current_request_id() -> str:
    return _request_id.get()


class _RequestIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = current_request_id()
        return True


class JsonFormatter(logging.Formatter):
    _EXTRA = ("method", "path", "status", "duration_ms")

    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
            "request_id": getattr(record, "request_id", "-"),
        }
        for key in self._EXTRA:
            if hasattr(record, key):
                payload[key] = getattr(record, key)
        if record.exc_info:
            payload["exc"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


def configure_logging(level: str, as_json: bool) -> None:
    handler = logging.StreamHandler()
    handler.addFilter(_RequestIdFilter())
    if as_json:
        handler.setFormatter(JsonFormatter())
    else:
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s [%(request_id)s] %(name)s: %(message)s"))
    logger.handlers = [handler]
    logger.setLevel(level)
    logger.propagate = False


_BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0)


def _label(value: str) -> str:
    return value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


class RequestMetrics:
    """Request counters and a latency histogram in Prometheus text format.

    Hand-rolled to avoid a dependency. Routes are recorded by their path
    template ("/api/pantry/items/{item_id}"), never the raw path, so label
    cardinality stays bounded; unmatched paths share one label.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._requests: dict[tuple[str, str, str], int] = {}
        self._buckets: dict[tuple[str, str], list[int]] = {}
        self._sums: dict[tuple[str, str], float] = {}
        self._counts: dict[tuple[str, str], int] = {}
        self.in_progress = 0

    def started(self) -> None:
        with self._lock:
            self.in_progress += 1

    def finished(self, method: str, route: str, status: int, seconds: float) -> None:
        key = (method, route)
        with self._lock:
            self.in_progress -= 1
            full = (method, route, str(status))
            self._requests[full] = self._requests.get(full, 0) + 1
            buckets = self._buckets.setdefault(key, [0] * len(_BUCKETS))
            for index, bound in enumerate(_BUCKETS):
                if seconds <= bound:
                    buckets[index] += 1
            self._sums[key] = self._sums.get(key, 0.0) + seconds
            self._counts[key] = self._counts.get(key, 0) + 1

    def render(self) -> str:
        with self._lock:
            lines = [
                "# HELP smartpantry_http_requests_total HTTP requests by method, route and status.",
                "# TYPE smartpantry_http_requests_total counter",
            ]
            for (method, route, status), count in sorted(self._requests.items()):
                lines.append(
                    f'smartpantry_http_requests_total{{method="{method}",route="{_label(route)}",status="{status}"}} {count}'
                )
            lines += [
                "# HELP smartpantry_http_request_duration_seconds Request latency.",
                "# TYPE smartpantry_http_request_duration_seconds histogram",
            ]
            for (method, route), buckets in sorted(self._buckets.items()):
                labels = f'method="{method}",route="{_label(route)}"'
                for bound, count in zip(_BUCKETS, buckets):
                    lines.append(f'smartpantry_http_request_duration_seconds_bucket{{{labels},le="{bound}"}} {count}')
                total = self._counts[(method, route)]
                lines.append(f'smartpantry_http_request_duration_seconds_bucket{{{labels},le="+Inf"}} {total}')
                lines.append(f"smartpantry_http_request_duration_seconds_sum{{{labels}}} {self._sums[(method, route)]:.6f}")
                lines.append(f"smartpantry_http_request_duration_seconds_count{{{labels}}} {total}")
            lines += [
                "# HELP smartpantry_http_requests_in_progress Requests being handled now.",
                "# TYPE smartpantry_http_requests_in_progress gauge",
                f"smartpantry_http_requests_in_progress {self.in_progress}",
            ]
        return "\n".join(lines) + "\n"


metrics = RequestMetrics()


def _route_template(request: Request) -> str:
    route = request.scope.get("route")
    return getattr(route, "path", None) or "unmatched"


class RequestContextMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        incoming = request.headers.get(REQUEST_ID_HEADER, "").strip()
        # Cap length so a client cannot flood logs through the header.
        request_id = incoming[:64] if incoming else uuid.uuid4().hex
        token = _request_id.set(request_id)
        started = time.perf_counter()
        metrics.started()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
        finally:
            elapsed = time.perf_counter() - started
            duration_ms = round(elapsed * 1000, 1)
            metrics.finished(request.method, _route_template(request), status, elapsed)
        response.headers[REQUEST_ID_HEADER] = request_id
        logger.info(
            "request",
            extra={
                "method": request.method,
                "path": request.url.path,
                "status": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        _request_id.reset(token)
        return response
