from tests.test_household import _household_with_invite, _second_user

from app.live_sync import describe


def test_writes_map_to_activity_and_personal_ones_are_skipped() -> None:
    assert describe("POST", "/api/pantry/cooks") == ("pantry", "از موجودی مصرف کرد")
    assert describe("GET", "/api/pantry/stocks") is None
    assert describe("PATCH", "/api/recipes/3/meta") is None
    assert describe("POST", "/api/assistant/chat") is None
    assert describe("POST", "/api/household/join") is None


def test_one_members_change_reaches_the_other() -> None:
    owner, invite = _household_with_invite()
    sara = _second_user(owner, "sara@example.com", "سارا")
    sara.post("/api/household/join", json={"code": invite["code"]})

    made = sara.post("/api/shopping/lists", json={"name": "مهمانی"})
    assert made.status_code == 201, made.text
    feed = owner.get("/api/household/activity").json()
    assert feed[0]["actor_name"] == "سارا"
    assert feed[0]["text"] == "سارا لیست خرید را تغییر داد"
    assert feed[0]["area"] == "shopping"

    token = owner.headers["Authorization"].split(" ", 1)[1]
    with owner.stream("GET", "/api/household/stream", params={"token": token, "after": 0, "once": True}) as response:
        assert response.headers["content-type"].startswith("text/event-stream")
        body = "".join(response.iter_text())
    assert "event: activity" in body
    assert "سارا" in body

    # Later rows only.
    last = feed[0]["seq"]
    assert owner.get("/api/household/activity", params={"after": last}).json() == []


def test_failed_writes_and_other_households_stay_out_of_the_feed() -> None:
    owner, _ = _household_with_invite()
    assert owner.post("/api/shopping/lists", json={"name": ""}).status_code == 422
    assert owner.get("/api/household/activity").json() == []
    stranger = _second_user(owner, "x@example.com", "غریبه")
    stranger.post("/api/shopping/lists", json={"name": "مال خودم"})
    assert owner.get("/api/household/activity").json() == []


def test_stream_needs_a_valid_token() -> None:
    owner, _ = _household_with_invite()
    assert owner.get("/api/household/stream", params={"token": "not-a-token", "once": True}).status_code == 401
