from tests.test_household import _household_with_invite, _second_user


def _list_ids(client) -> set[int]:
    return {row["list_id"] for row in client.get("/api/shopping/lists").json()}


def test_members_share_data_and_guests_only_read() -> None:
    owner, invite = _household_with_invite()
    made = owner.post("/api/shopping/lists", json={"name": "خرید مشترک"})
    assert made.status_code == 201, made.text
    list_id = made.json()["list_id"]

    sara = _second_user(owner, "sara@example.com", "سارا")
    assert list_id not in _list_ids(sara)  # her own lists until she joins
    sara.post("/api/household/join", json={"code": invite["code"]})
    assert list_id in _list_ids(sara)
    renamed = sara.patch(f"/api/shopping/lists/{list_id}", json={"name": "خرید هفته"})
    assert renamed.status_code == 200, renamed.text
    assert owner.get(f"/api/shopping/lists/{list_id}").json()["list"]["name"] == "خرید هفته"

    guest_invite = owner.post("/api/household/invites", json={"role": "guest"}).json()
    guest = _second_user(owner, "guest@example.com", "مهمان")
    guest.post("/api/household/join", json={"code": guest_invite["code"]})
    assert guest.get(f"/api/shopping/lists/{list_id}").status_code == 200
    refused = guest.post("/api/shopping/lists", json={"name": "مال من"})
    assert refused.status_code == 403
    assert refused.json()["code"] == "forbidden"

    # The creator holds the shared data, so they can't walk away from it.
    assert owner.post("/api/household/leave").status_code == 422
    assert sara.post("/api/household/leave").json() == {"household": None}
    assert list_id not in _list_ids(sara)
