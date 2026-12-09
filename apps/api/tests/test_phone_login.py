import json

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.modules.identity.phone import (
    MAX_ATTEMPTS,
    LogSmsSender,
    MemoryPhoneCodes,
    PhoneCodes,
    SmsIrSender,
    SmsUnavailableError,
    TooSoonError,
    normalize_phone,
)
from app.shared.errors import BadRequestError


def _client() -> tuple[TestClient, LogSmsSender]:
    app = create_app(repository="memory")
    sender = LogSmsSender()
    app.state.accounts._phone_codes._sender = sender
    return TestClient(app), sender


def _code(client: TestClient, sender: LogSmsSender, phone: str = "09121234567") -> str:
    sent = client.post("/api/identity/phone/code", json={"phone": phone})
    assert sent.status_code == 200, sent.text
    return sender.sent[-1][1]


@pytest.mark.parametrize(
    "raw",
    ["09121234567", "۰۹۱۲۱۲۳۴۵۶۷", "+989121234567", "00989121234567", "989121234567", "9121234567", "0912 123 4567"],
)
def test_phone_numbers_are_normalized(raw: str) -> None:
    assert normalize_phone(raw) == "09121234567"


@pytest.mark.parametrize("raw", ["0212345678", "0912123456", "abc", "+18005551234"])
def test_bad_numbers_are_refused(raw: str) -> None:
    with pytest.raises(BadRequestError):
        normalize_phone(raw)


def test_options_say_sms_is_on_in_development() -> None:
    client, _ = _client()
    assert client.get("/api/identity/options").json() == {"sms": True}


def test_a_new_number_signs_up_with_a_name_then_signs_in_again() -> None:
    client, sender = _client()
    code = _code(client, sender)
    assert len(code) == 5 and code.isdigit()
    assert sender.sent[-1][0] == "09121234567"

    # Right code, no account yet: the app is asked for a name and the code still works.
    first = client.post("/api/identity/phone/verify", json={"phone": "09121234567", "code": code})
    assert first.status_code == 409
    assert first.json()["detail"] == "name_required"

    made = client.post("/api/identity/phone/verify", json={"phone": "+989121234567", "code": code, "display_name": "مریم"})
    assert made.status_code == 200, made.text
    session = made.json()
    assert session["phone"] == "09121234567"
    assert session["email"] is None
    assert session["has_password"] is False
    assert session["refresh_token"]

    # The code is spent.
    again = client.post("/api/identity/phone/verify", json={"phone": "09121234567", "code": code})
    assert again.status_code == 422

    me = client.get("/api/identity/me", headers={"Authorization": f"Bearer {session['access_token']}"}).json()
    assert me["display_name"] == "مریم"

    # Next time the same number goes straight in.
    clock = [0.0]
    client.app.state.accounts._phone_codes._clock = lambda: clock[0] + 10_000
    second = _code(client, sender)
    back = client.post("/api/identity/phone/verify", json={"phone": "09121234567", "code": second})
    assert back.status_code == 200
    assert back.json()["user_id"] == session["user_id"]


def test_an_sms_account_sets_a_password_then_signs_in_with_number_and_password() -> None:
    client, sender = _client()
    code = _code(client, sender)
    session = client.post(
        "/api/identity/phone/verify", json={"phone": "09121234567", "code": code, "display_name": "علی"}
    ).json()
    auth = {"Authorization": f"Bearer {session['access_token']}"}
    # No password yet, so no current password is needed for the first one.
    made = client.post("/api/identity/password", json={"current_password": "", "new_password": "new-secret-99"}, headers=auth)
    assert made.status_code == 200, made.text
    assert client.get("/api/identity/me", headers=auth).json()["has_password"] is True

    ok = client.post("/api/identity/login", json={"email": "۰۹۱۲۱۲۳۴۵۶۷", "password": "new-secret-99"})
    assert ok.status_code == 200, ok.text
    assert ok.json()["user_id"] == session["user_id"]
    wrong = client.post("/api/identity/login", json={"email": "09121234567", "password": "nope-nope-1"})
    assert wrong.status_code == 401


def test_an_sms_account_cannot_sign_in_with_any_password_before_setting_one() -> None:
    client, sender = _client()
    code = _code(client, sender)
    client.post("/api/identity/phone/verify", json={"phone": "09121234567", "code": code, "display_name": "علی"})
    for guess in ("!", "", "password1"):
        assert client.post("/api/identity/login", json={"email": "09121234567", "password": guess}).status_code == 401


def test_email_and_password_sign_in_still_works() -> None:
    client, _ = _client()
    ok = client.post("/api/identity/login", json={"email": "demo@smartpantry.local", "password": "demo-pantry"})
    assert ok.status_code == 200
    assert ok.json()["has_password"] is True


def test_wrong_codes_run_out() -> None:
    client, sender = _client()
    code = _code(client, sender)
    wrong = "00000" if code != "00000" else "11111"
    for _ in range(MAX_ATTEMPTS):
        response = client.post("/api/identity/phone/verify", json={"phone": "09121234567", "code": wrong})
        assert response.status_code == 422
        assert response.json()["detail"] == "کد نادرست است"
    # Even the right code is dead now.
    dead = client.post("/api/identity/phone/verify", json={"phone": "09121234567", "code": code, "display_name": "x y"})
    assert dead.status_code == 422


def test_resend_waits_a_minute_and_codes_expire() -> None:
    now = [1_000.0]
    codes = PhoneCodes(MemoryPhoneCodes(), LogSmsSender(), clock=lambda: now[0])
    codes.send("09121234567")
    with pytest.raises(TooSoonError):
        codes.send("09121234567")
    now[0] += 61
    codes.send("09121234567")
    code = codes._sender.sent[-1][1]
    now[0] += 121
    with pytest.raises(BadRequestError):
        codes.check("09121234567", code)


def test_resending_too_soon_is_429() -> None:
    client, sender = _client()
    _code(client, sender)
    again = client.post("/api/identity/phone/code", json={"phone": "09121234567"})
    assert again.status_code == 429
    assert int(again.headers["Retry-After"]) > 0


def test_sends_are_capped_per_client() -> None:
    client, sender = _client()
    statuses = [
        client.post("/api/identity/phone/code", json={"phone": f"0912000000{i}"}).status_code for i in range(7)
    ]
    assert statuses[:5] == [200] * 5
    assert statuses[5:] == [429, 429]
    assert len(sender.sent) == 5


def test_a_failed_send_frees_the_number() -> None:
    class Broken:
        available = True

        def send_code(self, phone: str, code: str) -> None:
            raise SmsUnavailableError("down")

    app = create_app(repository="memory")
    app.state.accounts._phone_codes._sender = Broken()
    client = TestClient(app)
    assert client.post("/api/identity/phone/code", json={"phone": "09121234567"}).status_code == 503
    assert app.state.accounts._phone_codes._store.get("09121234567") is None


def test_sms_ir_request_shape(monkeypatch) -> None:
    seen = {}

    class Answer:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return json.dumps({"status": 1, "message": "موفق"}).encode()

    def fake_urlopen(request, timeout):
        seen["url"] = request.full_url
        seen["key"] = request.get_header("X-api-key")
        seen["body"] = json.loads(request.data)
        return Answer()

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    SmsIrSender("k-123", 555, "CODE").send_code("09121234567", "12345")
    assert seen["url"] == "https://api.sms.ir/v1/send/verify"
    assert seen["key"] == "k-123"
    assert seen["body"] == {"mobile": "09121234567", "templateId": 555, "parameters": [{"name": "CODE", "value": "12345"}]}


def test_sms_ir_refusal_is_an_error(monkeypatch) -> None:
    class Answer:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return json.dumps({"status": 0, "message": "خطا"}).encode()

    monkeypatch.setattr("urllib.request.urlopen", lambda request, timeout: Answer())
    with pytest.raises(SmsUnavailableError):
        SmsIrSender("k", 1).send_code("09121234567", "12345")


def test_sms_ir_is_available_only_once_the_template_is_approved(monkeypatch) -> None:
    status = {"value": 1}
    calls = []

    class Answer:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return json.dumps({"status": 1, "data": [{"id": 9, "status": 2}, {"id": 555, "status": status["value"]}]}).encode()

    def fake_urlopen(request, timeout):
        calls.append(request.full_url)
        return Answer()

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    now = [0.0]
    sender = SmsIrSender("k", 555, clock=lambda: now[0])
    assert sender.available is False
    assert sender.available is False
    assert len(calls) == 1  # remembered
    status["value"] = 2
    now[0] += 299
    assert sender.available is False
    now[0] += 2
    assert sender.available is True
    assert calls == ["https://api.sms.ir/v1/templates"] * 2
