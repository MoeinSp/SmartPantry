from datetime import date, timedelta

from fastapi.testclient import TestClient

from tests.support import new_user_client, signed_in_client

from app.modules.planner.service import week_start

# Wednesday 25 Nov 2026 belongs to the week that starts on Saturday 21 Nov.
SATURDAY = date(2026, 11, 21)


def _first_recipe(client) -> dict:
    return client.get("/api/recipes").json()[0]


def test_weeks_start_on_saturday() -> None:
    assert week_start(date(2026, 11, 25)) == SATURDAY
    assert week_start(SATURDAY) == SATURDAY
    assert week_start(date(2026, 11, 27)) == SATURDAY  # Friday ends the week


def test_a_week_has_seven_days_with_jalali_labels() -> None:
    client = signed_in_client()
    week = client.get("/api/planner/week", params={"start": "2026-11-25"}).json()
    assert week["start"] == SATURDAY.isoformat()
    assert [day["weekday"] for day in week["days"]] == list(range(7))
    assert week["days"][0]["jalali"] == "1405/08/30"
    assert week["meal_count"] == 0


def test_add_move_and_remove_a_meal() -> None:
    client = signed_in_client()
    recipe = _first_recipe(client)
    made = client.post(
        "/api/planner/entries",
        json={"day": "2026-11-22", "slot": "lunch", "recipe_id": recipe["recipe_id"], "servings": 4},
    )
    assert made.status_code == 201, made.text
    entry = made.json()
    assert entry["title"] == recipe["title"]

    # Dragging to another day and slot is a patch.
    moved = client.patch(f"/api/planner/entries/{entry['entry_id']}", json={"day": "2026-11-24", "slot": "dinner"})
    assert moved.status_code == 200, moved.text
    week = client.get("/api/planner/week", params={"start": "2026-11-21"}).json()
    tuesday = next(day for day in week["days"] if day["day"] == "2026-11-24")
    assert [item["slot"] for item in tuesday["entries"]] == ["dinner"]

    removed = client.delete(f"/api/planner/entries/{entry['entry_id']}")
    assert removed.json()["entry_id"] == entry["entry_id"]
    assert client.get("/api/planner/week", params={"start": "2026-11-21"}).json()["meal_count"] == 0


def test_unknown_recipe_and_full_slot_are_refused() -> None:
    client = signed_in_client()
    missing = client.post("/api/planner/entries", json={"day": "2026-11-22", "slot": "lunch", "recipe_id": 999999})
    assert missing.status_code == 404
    recipe_id = _first_recipe(client)["recipe_id"]
    body = {"day": "2026-11-22", "slot": "lunch", "recipe_id": recipe_id}
    for _ in range(3):
        assert client.post("/api/planner/entries", json=body).status_code == 201
    assert client.post("/api/planner/entries", json=body).status_code >= 400


def test_meals_are_private() -> None:
    owner = signed_in_client()
    recipe_id = _first_recipe(owner)["recipe_id"]
    entry = owner.post("/api/planner/entries", json={"day": "2026-11-22", "slot": "lunch", "recipe_id": recipe_id}).json()
    # A second account on the same app must not touch the owner's meal.
    other = TestClient(owner.app)
    created = other.post(
        "/api/identity/register",
        json={"email": "planner@smartpantry.local", "password": "pantry-pass", "display_name": "دیگری"},
    )
    assert created.status_code == 200, created.text
    other.headers["Authorization"] = f"Bearer {created.json()['access_token']}"
    assert other.delete(f"/api/planner/entries/{entry['entry_id']}").status_code == 404
    assert other.get("/api/planner/week", params={"start": "2026-11-21"}).json()["meal_count"] == 0


def test_autofill_then_a_weekly_shopping_list() -> None:
    client = signed_in_client()
    filled = client.post("/api/planner/week/autofill", json={"start": "2026-11-21", "slots": ["lunch", "dinner"], "servings": 2})
    assert filled.status_code == 200, filled.text
    week = filled.json()
    assert week["meal_count"] == 14
    assert all(len(day["entries"]) == 2 for day in week["days"])
    # Autofill leaves filled slots alone.
    again = client.post("/api/planner/week/autofill", json={"start": "2026-11-21"}).json()
    assert again["meal_count"] == 14

    sent = client.post("/api/planner/week/shopping", json={"start": "2026-11-21"})
    assert sent.status_code == 201, sent.text
    body = sent.json()
    assert body["recipes"] >= 1
    assert body["list_name"].startswith("خرید هفتهٔ")
    lists = client.get("/api/shopping/lists").json()
    made = next(row for row in lists if row["list_id"] == body["list_id"])
    assert made["kind"] == "weekly"
    assert len(made["plans"]) == body["recipes"]


def test_autofill_works_for_a_new_user_with_an_empty_pantry() -> None:
    # Suggestions skip recipes the pantry has nothing for, so an empty pantry has
    # none; auto-fill used to fail with "دستوری برای پیشنهاد نیست".
    client = new_user_client()
    assert client.get("/api/pantry/stocks").json() == []
    assert client.get("/api/recipes/suggestions").json() == []

    filled = client.post("/api/planner/week/autofill", json={"start": "2026-11-21", "slots": ["lunch", "dinner"], "servings": 2})
    assert filled.status_code == 200, filled.text
    week = filled.json()
    assert week["meal_count"] == 14
    # Enough recipes to choose from, so the week is not one dish on repeat.
    recipe_ids = {entry["recipe_id"] for day in week["days"] for entry in day["entries"]}
    assert len(recipe_ids) >= 7


def test_an_empty_week_cannot_become_a_list() -> None:
    client = signed_in_client()
    start = (SATURDAY + timedelta(days=70)).isoformat()
    assert client.post("/api/planner/week/shopping", json={"start": start}).status_code >= 400


def test_clearing_a_week() -> None:
    client = signed_in_client()
    client.post("/api/planner/week/autofill", json={"start": "2026-11-21", "slots": ["dinner"]})
    cleared = client.delete("/api/planner/week", params={"start": "2026-11-21"})
    assert cleared.json()["meal_count"] == 0
