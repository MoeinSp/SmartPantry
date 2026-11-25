from fastapi.testclient import TestClient

from app.main import create_app
from app.shared.users import DEMO_EMAIL, DEMO_NAME, DEMO_PASSWORD
from tests.support import signed_in_client


def test_demo_login_returns_a_session_and_profile() -> None:
    client = TestClient(create_app(repository="memory"))
    denied = client.get("/api/identity/me")
    assert denied.status_code == 401

    logged_in = client.post(
        "/api/identity/login",
        json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD},
    )
    assert logged_in.status_code == 200
    body = logged_in.json()
    assert body["display_name"] == DEMO_NAME
    assert body["access_token"]

    me = client.get("/api/identity/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200
    assert me.json()["email"] == DEMO_EMAIL


def test_wrong_password_and_short_password_are_rejected() -> None:
    client = TestClient(create_app(repository="memory"))
    wrong = client.post(
        "/api/identity/login",
        json={"email": DEMO_EMAIL, "password": "not-the-password"},
    )
    assert wrong.status_code == 401
    short = client.post(
        "/api/identity/register",
        json={"email": "new@smartpantry.local", "password": "short", "display_name": "نو"},
    )
    assert short.status_code == 422


def test_a_new_account_starts_empty_and_cannot_see_the_demo_pantry() -> None:
    demo = signed_in_client()
    demo_egg = next(row for row in demo.get("/api/pantry/stocks").json() if row["name_fa"] == "تخم‌مرغ")
    assert demo_egg["quantity"] == "6"

    fresh = TestClient(create_app(repository="memory"))
    created = fresh.post(
        "/api/identity/register",
        json={"email": "neda@smartpantry.local", "password": "pantry-pass", "display_name": "ندا"},
    )
    assert created.status_code == 200
    assert created.json()["display_name"] == "ندا"
    fresh.headers["Authorization"] = f"Bearer {created.json()['access_token']}"
    assert fresh.get("/api/pantry/stocks").json() == []
    assert fresh.get("/api/shopping/lines").json() == []

    duplicate = fresh.post(
        "/api/identity/register",
        json={"email": "Neda@smartpantry.local", "password": "pantry-pass", "display_name": "ندا"},
    )
    assert duplicate.status_code == 409


def test_profile_name_and_password_can_change() -> None:
    client = signed_in_client()
    renamed = client.patch("/api/identity/me", json={"display_name": "مهمان خانه"})
    assert renamed.status_code == 200
    assert renamed.json()["display_name"] == "مهمان خانه"

    rejected = client.post(
        "/api/identity/password",
        json={"current_password": "wrong-password", "new_password": "fresh-pantry"},
    )
    assert rejected.status_code == 401

    changed = client.post(
        "/api/identity/password",
        json={"current_password": DEMO_PASSWORD, "new_password": "fresh-pantry"},
    )
    assert changed.status_code == 200
    again = client.post(
        "/api/identity/login",
        json={"email": DEMO_EMAIL, "password": "fresh-pantry"},
    )
    assert again.status_code == 200
