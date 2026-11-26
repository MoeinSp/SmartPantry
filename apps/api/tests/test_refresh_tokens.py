from fastapi.testclient import TestClient

from app.main import create_app
from app.modules.identity.refresh import MemoryRefreshStore, RefreshTokens
from app.shared.errors import BadRequestError
from app.shared.users import DEMO_EMAIL, DEMO_PASSWORD

import pytest


def _login(client: TestClient) -> dict:
    response = client.post("/api/identity/login", json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD})
    assert response.status_code == 200
    return response.json()


def test_login_returns_a_short_access_token_and_a_refresh_token():
    session = _login(TestClient(create_app(repository="memory")))
    assert session["refresh_token"]
    assert session["expires_in"] == 15 * 60


def test_refresh_rotates_and_the_new_access_token_works():
    client = TestClient(create_app(repository="memory"))
    first = _login(client)
    second = client.post("/api/identity/refresh", json={"refresh_token": first["refresh_token"]})
    assert second.status_code == 200
    body = second.json()
    assert body["refresh_token"] != first["refresh_token"]
    me = client.get("/api/identity/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200


def test_reusing_a_spent_refresh_token_kills_the_family():
    client = TestClient(create_app(repository="memory"))
    first = _login(client)["refresh_token"]
    second = client.post("/api/identity/refresh", json={"refresh_token": first}).json()["refresh_token"]
    # The old one shows up again: treat it as stolen.
    assert client.post("/api/identity/refresh", json={"refresh_token": first}).status_code == 401
    # The legitimate next token is gone too.
    assert client.post("/api/identity/refresh", json={"refresh_token": second}).status_code == 401


def test_logout_revokes_the_refresh_token():
    client = TestClient(create_app(repository="memory"))
    token = _login(client)["refresh_token"]
    assert client.post("/api/identity/logout", json={"refresh_token": token}).status_code == 200
    assert client.post("/api/identity/refresh", json={"refresh_token": token}).status_code == 401


def test_changing_password_ends_other_sessions_refresh():
    client = TestClient(create_app(repository="memory"))
    other = _login(client)["refresh_token"]
    session = _login(client)
    client.headers["Authorization"] = f"Bearer {session['access_token']}"
    changed = client.post(
        "/api/identity/password",
        json={"current_password": DEMO_PASSWORD, "new_password": "brand-new-pass-1"},
    )
    assert changed.status_code == 200
    assert client.post("/api/identity/refresh", json={"refresh_token": other}).status_code == 401


def test_garbage_refresh_token_is_401():
    client = TestClient(create_app(repository="memory"))
    assert client.post("/api/identity/refresh", json={"refresh_token": "nope"}).status_code == 401


def test_expired_refresh_token_is_refused():
    now = [1000.0]
    tokens = RefreshTokens(MemoryRefreshStore(), ttl_seconds=60, clock=lambda: now[0])
    raw = tokens.issue(7)
    now[0] += 61
    with pytest.raises(BadRequestError):
        tokens.rotate(raw)
