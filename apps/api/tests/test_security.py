from fastapi.testclient import TestClient

from app.main import create_app
from app.shared.security import LoginLimiter
from app.shared.users import DEMO_EMAIL, DEMO_PASSWORD


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_limiter_blocks_after_max_failures_and_reopens_after_window():
    clock = FakeClock()
    limiter = LoginLimiter(max_failures=3, window_seconds=60, clock=clock)
    key = limiter.key("1.2.3.4", " A@B.com ")
    assert key == limiter.key("1.2.3.4", "a@b.com")
    for _ in range(3):
        assert limiter.retry_after(key) == 0
        limiter.fail(key)
    assert limiter.retry_after(key) > 0
    clock.now += 61
    assert limiter.retry_after(key) == 0


def test_success_clears_failures():
    limiter = LoginLimiter(max_failures=2, window_seconds=60, clock=FakeClock())
    key = limiter.key("x", "a@b.com")
    limiter.fail(key)
    limiter.succeed(key)
    limiter.fail(key)
    assert limiter.retry_after(key) == 0


def test_login_returns_429_after_repeated_wrong_passwords():
    client = TestClient(create_app(repository="memory"))
    wrong = {"email": DEMO_EMAIL, "password": "not-the-password"}
    limit = client.app.state.login_limiter.max_failures
    for _ in range(limit):
        assert client.post("/api/identity/login", json=wrong).status_code == 401
    blocked = client.post("/api/identity/login", json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD})
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) > 0


def test_other_accounts_are_not_blocked():
    client = TestClient(create_app(repository="memory"))
    limit = client.app.state.login_limiter.max_failures
    for _ in range(limit):
        client.post("/api/identity/login", json={"email": "someone@else.com", "password": "nope-nope"})
    ok = client.post("/api/identity/login", json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD})
    assert ok.status_code == 200


def test_security_headers_on_api_responses():
    client = TestClient(create_app(repository="memory"))
    response = client.get("/version")
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert "default-src 'none'" in response.headers["Content-Security-Policy"]
    assert "Strict-Transport-Security" not in response.headers


def test_docs_keep_their_scripts():
    client = TestClient(create_app(repository="memory"))
    assert "Content-Security-Policy" not in client.get("/docs").headers
