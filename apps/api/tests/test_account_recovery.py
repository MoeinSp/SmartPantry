"""Forgotten passwords (by SMS code) and users closing their own account."""

from fastapi.testclient import TestClient

from tests.test_phone_login import _client, _code


def _sms_account(client: TestClient, sender, phone: str = "09121234567", password: str | None = "first-secret-1") -> dict:
    code = _code(client, sender, phone)
    session = client.post("/api/identity/phone/verify", json={"phone": phone, "code": code, "display_name": "مریم"}).json()
    if password:
        auth = {"Authorization": f"Bearer {session['access_token']}"}
        assert client.post("/api/identity/password", json={"current_password": "", "new_password": password}, headers=auth).status_code == 200
    return session


def test_a_forgotten_password_is_replaced_with_a_texted_code() -> None:
    client, sender = _client()
    first = _sms_account(client, sender)

    code = _code(client, sender)
    reset = client.post("/api/identity/password/reset", json={"phone": "۰۹۱۲۱۲۳۴۵۶۷", "code": code, "new_password": "second-secret-2"})

    assert reset.status_code == 200, reset.text
    assert reset.json()["user_id"] == first["user_id"]
    assert client.post("/api/identity/login", json={"email": "09121234567", "password": "first-secret-1"}).status_code == 401
    assert client.post("/api/identity/login", json={"email": "09121234567", "password": "second-secret-2"}).status_code == 200
    # Old sessions cannot refresh any more, and the code is spent.
    assert client.post("/api/identity/refresh", json={"refresh_token": first["refresh_token"]}).status_code == 401
    again = client.post("/api/identity/password/reset", json={"phone": "09121234567", "code": code, "new_password": "third-secret-3"})
    assert again.status_code == 422


def test_reset_refuses_a_wrong_code_a_short_password_and_an_unknown_number() -> None:
    client, sender = _client()
    _sms_account(client, sender)
    code = _code(client, sender)
    assert client.post("/api/identity/password/reset", json={"phone": "09121234567", "code": "000000" if code != "000000" else "111111", "new_password": "long-enough-1"}).status_code == 422
    assert client.post("/api/identity/password/reset", json={"phone": "09121234567", "code": code, "new_password": "short"}).status_code == 422

    stranger = _code(client, sender, "09350000000")
    unknown = client.post("/api/identity/password/reset", json={"phone": "09350000000", "code": stranger, "new_password": "long-enough-1"})
    assert unknown.status_code == 422 and "ثبت‌نام" in unknown.json()["detail"]


def test_a_user_deletes_their_own_account_with_their_password() -> None:
    client, sender = _client()
    session = _sms_account(client, sender)
    auth = {"Authorization": f"Bearer {session['access_token']}"}

    wrong = client.post("/api/identity/me/delete", json={"password": "not-it-at-all"}, headers=auth)
    # A wrong password is not a lost session: 422, never 401.
    assert wrong.status_code == 422

    assert client.post("/api/identity/me/delete", json={"password": "first-secret-1"}, headers=auth).status_code == 200
    assert client.post("/api/identity/login", json={"email": "09121234567", "password": "first-secret-1"}).status_code == 401
    assert client.post("/api/identity/refresh", json={"refresh_token": session["refresh_token"]}).status_code == 401
    # The number is free again for a new account.
    code = _code(client, sender)
    fresh = client.post("/api/identity/phone/verify", json={"phone": "09121234567", "code": code, "display_name": "تازه"})
    assert fresh.status_code == 200 and fresh.json()["user_id"] != session["user_id"]


def test_an_account_without_a_password_confirms_with_the_word() -> None:
    client, sender = _client()
    session = _sms_account(client, sender, password=None)
    auth = {"Authorization": f"Bearer {session['access_token']}"}
    assert client.post("/api/identity/me/delete", json={"confirm": "بله"}, headers=auth).status_code == 422
    assert client.post("/api/identity/me/delete", json={"confirm": " حذف "}, headers=auth).status_code == 200


def test_deleting_needs_a_signed_in_user() -> None:
    client, _ = _client()
    assert client.post("/api/identity/me/delete", json={"confirm": "حذف"}).status_code == 401
