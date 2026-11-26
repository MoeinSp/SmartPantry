from fastapi.testclient import TestClient

from tests.support import signed_in_client


def test_prefs_start_empty_and_follow_the_user_to_another_device() -> None:
    phone = signed_in_client()
    assert phone.get("/api/identity/prefs").json()["version"] == 0
    saved = phone.patch(
        "/api/identity/prefs", json={"changes": {"theme": "dark", "digits": "latn"}, "base_version": 0}
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["conflict"] is False
    assert saved.json()["version"] == 1

    tablet = TestClient(phone.app)
    tablet.headers["Authorization"] = phone.headers["Authorization"]
    assert tablet.get("/api/identity/prefs").json()["prefs"] == {"theme": "dark", "digits": "latn"}


def test_a_stale_write_wins_and_the_ledger_keeps_what_it_replaced() -> None:
    client = signed_in_client()
    client.patch("/api/identity/prefs", json={"changes": {"theme": "dark"}, "base_version": 0, "device": "phone"})
    # The tablet was offline and still thinks the version is 0.
    late = client.patch(
        "/api/identity/prefs", json={"changes": {"theme": "light"}, "base_version": 0, "device": "tablet"}
    )
    assert late.json()["conflict"] is True
    assert late.json()["prefs"]["theme"] == "light"
    assert late.json()["version"] == 2

    ledger = client.get("/api/identity/prefs/changes").json()
    assert ledger[0]["device"] == "tablet"
    assert ledger[0]["conflict"] is True
    assert ledger[0]["overwritten"] == {"theme": "dark"}


def test_null_resets_a_key_and_oversized_writes_are_refused() -> None:
    client = signed_in_client()
    client.patch("/api/identity/prefs", json={"changes": {"scale": "large"}})
    reset = client.patch("/api/identity/prefs", json={"changes": {"scale": None}, "base_version": 1})
    assert "scale" not in reset.json()["prefs"]
    big = client.patch("/api/identity/prefs", json={"changes": {"note": "x" * 9000}})
    assert big.status_code == 422


def test_prefs_need_sign_in() -> None:
    client = signed_in_client()
    client.headers.pop("Authorization")
    assert client.get("/api/identity/prefs").status_code == 401
