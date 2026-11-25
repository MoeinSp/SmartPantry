from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.support import signed_in_client

from app.modules.household.memory import MemoryHouseholdStore
from app.modules.household.schemas import HouseholdIn, InviteIn, JoinIn
from app.modules.household.service import HouseholdService, normalize_code


def _second_user(owner: TestClient, email: str, name: str) -> TestClient:
    client = TestClient(owner.app)
    made = client.post(
        "/api/identity/register",
        json={"email": email, "password": "secret-pass-1", "display_name": name},
    )
    assert made.status_code in (200, 201), made.text
    client.headers["Authorization"] = f"Bearer {made.json()['access_token']}"
    return client


def _household_with_invite(role: str = "member", max_uses: int = 1) -> tuple[TestClient, dict]:
    owner = signed_in_client()
    made = owner.post("/api/household", json={"name": "خانهٔ ما"})
    assert made.status_code == 201, made.text
    invite = owner.post("/api/household/invites", json={"role": role, "max_uses": max_uses})
    assert invite.status_code == 201, invite.text
    return owner, invite.json()


def test_no_household_at_first() -> None:
    client = signed_in_client()
    assert client.get("/api/household").json() == {"household": None}


def test_create_makes_the_creator_owner() -> None:
    client = signed_in_client()
    made = client.post("/api/household", json={"name": "  خانهٔ   ما "}).json()
    assert made["name"] == "خانهٔ ما"
    assert made["my_role"] == "owner"
    assert [(m["role"], m["is_me"]) for m in made["members"]] == [("owner", True)]
    again = client.post("/api/household", json={"name": "دومی"})
    assert again.status_code == 409


def test_join_with_a_code_and_the_invite_is_used_up() -> None:
    owner, invite = _household_with_invite()
    assert invite["join_path"] == f"/join/{invite['code']}"
    sara = _second_user(owner, "sara@example.com", "سارا")

    preview = sara.get(f"/api/household/invites/{invite['code']}").json()
    assert preview["household_name"] == "خانهٔ ما"
    assert preview["member_count"] == 1

    # Codes typed by hand: lower case, dashes and spaces are fine.
    typed = invite["code"].lower()
    joined = sara.post("/api/household/join", json={"code": f"{typed[:4]}-{typed[4:]} "})
    assert joined.status_code == 200, joined.text
    assert joined.json()["my_role"] == "member"
    assert joined.json()["invites"] == []  # only the owner sees invites

    ali = _second_user(owner, "ali@example.com", "علی")
    used = ali.post("/api/household/join", json={"code": invite["code"]})
    assert used.status_code == 422

    names = [m["display_name"] for m in owner.get("/api/household").json()["household"]["members"]]
    assert names[1] == "سارا"


def test_unknown_and_revoked_codes_are_refused() -> None:
    owner, invite = _household_with_invite(max_uses=5)
    sara = _second_user(owner, "sara@example.com", "سارا")
    assert sara.post("/api/household/join", json={"code": "ZZZZZZZZ"}).status_code == 404
    assert owner.delete(f"/api/household/invites/{invite['invite_id']}").status_code == 200
    assert sara.post("/api/household/join", json={"code": invite["code"]}).status_code == 422
    assert owner.get("/api/household").json()["household"]["invites"] == []


def test_only_the_owner_manages() -> None:
    owner, invite = _household_with_invite(role="guest")
    guest = _second_user(owner, "guest@example.com", "مهمان")
    assert guest.post("/api/household/join", json={"code": invite["code"]}).json()["my_role"] == "guest"

    refused = guest.post("/api/household/invites", json={})
    assert refused.status_code == 403
    assert refused.json()["code"] == "forbidden"
    assert guest.patch("/api/household", json={"name": "خانهٔ من"}).status_code == 403
    assert guest.delete("/api/household/members/1").status_code == 403


def test_roles_change_and_ownership_moves() -> None:
    owner, invite = _household_with_invite(role="guest")
    sara = _second_user(owner, "sara@example.com", "سارا")
    sara_id = sara.post("/api/household/join", json={"code": invite["code"]}).json()["members"][1]["user_id"]

    promoted = owner.patch(f"/api/household/members/{sara_id}", json={"role": "member"}).json()
    assert {m["user_id"]: m["role"] for m in promoted["members"]}[sara_id] == "member"

    # The owner cannot leave while others remain; handing over ownership first works.
    assert owner.post("/api/household/leave").status_code == 422
    handed = owner.patch(f"/api/household/members/{sara_id}", json={"role": "owner"}).json()
    assert handed["my_role"] == "member"
    assert sara.get("/api/household").json()["household"]["my_role"] == "owner"
    # The creator keeps the shared data, so even after handing over they stay.
    assert owner.post("/api/household/leave").status_code == 422


def test_owner_removes_a_member_and_the_last_owner_closes_the_household() -> None:
    owner, invite = _household_with_invite()
    sara = _second_user(owner, "sara@example.com", "سارا")
    sara_id = sara.post("/api/household/join", json={"code": invite["code"]}).json()["members"][1]["user_id"]
    after = owner.delete(f"/api/household/members/{sara_id}").json()
    assert len(after["members"]) == 1
    assert sara.get("/api/household").json() == {"household": None}

    assert owner.post("/api/household/leave").json() == {"household": None}
    assert owner.post("/api/household", json={"name": "خانهٔ تازه"}).status_code == 201


def test_invites_expire() -> None:
    now = [datetime(2026, 11, 25, tzinfo=timezone.utc)]
    service = HouseholdService(MemoryHouseholdStore(), lambda uid: f"user {uid}", clock=lambda: now[0])
    service.create(1, HouseholdIn(name="خانه"))
    invite = service.invite(1, InviteIn(days=1))
    now[0] += timedelta(days=2)
    try:
        service.join(2, JoinIn(code=invite.code))
    except Exception as exc:  # noqa: BLE001
        assert "معتبر" in str(exc)
    else:
        raise AssertionError("an expired invite was accepted")


def test_codes_normalize_persian_digits() -> None:
    assert normalize_code("ab۲۳-cd ۴۵") == "AB23CD45"
