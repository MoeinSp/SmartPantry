from fastapi.testclient import TestClient

from app.modules.catalog.seed_data import BY_KEY
from tests.support import signed_in_client

EGG = BY_KEY["egg"].ingredient_id
OMELETTE = 1


def _qty(client: TestClient, ingredient_id: int) -> str:
    return next(row["quantity"] for row in client.get("/api/pantry/stocks").json() if row["ingredient_id"] == ingredient_id)


def _recipe_id(client: TestClient, title: str) -> int:
    return next(row["recipe_id"] for row in client.get("/api/recipes").json() if row["title"] == title)


def test_preview_cook_and_undo_over_http() -> None:
    client = signed_in_client()
    start = _qty(client, EGG)

    preview = client.get(f"/api/recipes/{OMELETTE}/cook-preview")
    assert preview.status_code == 200, preview.text
    assert preview.json()["can_cook"] is True
    assert client.get(f"/api/recipes/{OMELETTE}/cook-preview", params={"servings": 0}).status_code == 422

    cooked = client.post(f"/api/recipes/{OMELETTE}/cook", json={"servings": 2})
    assert cooked.status_code == 201, cooked.text
    event = cooked.json()
    assert event["can_undo"] is True
    assert _qty(client, EGG) != start

    history = client.get("/api/recipes/cooks").json()
    assert [row["event_id"] for row in history] == [event["event_id"]]

    undone = client.post(f"/api/recipes/cooks/{event['event_id']}/undo")
    assert undone.status_code == 200, undone.text
    assert undone.json()["undone_at"] is not None
    assert _qty(client, EGG) == start
    assert client.post(f"/api/recipes/cooks/{event['event_id']}/undo").status_code == 409
    assert client.post("/api/recipes/cooks/99999/undo").status_code == 404


def test_cooking_without_enough_stock_is_refused() -> None:
    client = signed_in_client()
    assert client.post(f"/api/recipes/{OMELETTE}/cook", json={"servings": 50}).status_code == 409
    assert client.post("/api/recipes/9999/cook").status_code == 404
    assert client.get("/api/recipes/cooks").json() == []


def test_missing_items_and_adding_them_to_shopping() -> None:
    client = signed_in_client()
    ghormeh = _recipe_id(client, "قورمه سبزی")
    missing = client.get(f"/api/recipes/{ghormeh}/missing")
    assert missing.status_code == 200
    wanted = {row["ingredient_id"] for row in missing.json()}
    assert len(wanted) == 5

    added = client.post(f"/api/recipes/{ghormeh}/missing/shopping")
    assert added.status_code == 200, added.text
    open_lines = {row["ingredient_id"] for row in client.get("/api/shopping/lines").json()}
    assert wanted <= open_lines


def test_suggestions_list() -> None:
    client = signed_in_client()
    rows = client.get("/api/recipes/suggestions", params={"limit": 5})
    assert rows.status_code == 200
    body = rows.json()
    assert 0 < len(body) <= 5
    assert all(row["reasons"] for row in body)
    assert client.get("/api/recipes/suggestions", params={"limit": 0}).status_code == 422


def test_personal_recipe_lifecycle_and_meta() -> None:
    client = signed_in_client()
    body = {
        "title": "تخممرغ ساده",
        "servings": 1,
        "steps": [{"body": "تخممرغ را بپز."}],
        "tags": ["breakfast"],
        "items": [{"ingredient_id": EGG, "qty": "1"}],
    }
    made = client.post("/api/recipes", json=body)
    assert made.status_code == 201, made.text
    recipe_id = made.json()["recipe_id"]
    assert made.json()["is_custom"] is True

    mine = client.get("/api/recipes", params={"mine": True}).json()
    assert [row["recipe_id"] for row in mine] == [recipe_id]
    assert client.get(f"/api/recipes/{recipe_id}", params={"servings": 3}).json()["items"][0]["required_qty"] == "3"

    meta = client.patch(f"/api/recipes/{recipe_id}/meta", json={"is_favorite": True, "rating": 4})
    assert meta.status_code == 200
    assert meta.json() == {"recipe_id": recipe_id, "is_favorite": True, "rating": 4, "note": None}
    favorites = client.get("/api/recipes", params={"favorites": True}).json()
    assert [row["recipe_id"] for row in favorites] == [recipe_id]

    edited = client.put(f"/api/recipes/{recipe_id}", json={**body, "title": "تخممرغ دوتایی"})
    assert edited.json()["title"] == "تخممرغ دوتایی"
    assert client.put(f"/api/recipes/{OMELETTE}", json=body).status_code == 422
    assert client.post("/api/recipes", json={**body, "tags": ["brunch"]}).status_code == 422

    assert client.delete(f"/api/recipes/{recipe_id}").status_code == 204
    assert client.get(f"/api/recipes/{recipe_id}").status_code == 404


def test_new_routes_need_sign_in() -> None:
    anonymous = TestClient(signed_in_client().app)
    assert anonymous.post(f"/api/recipes/{OMELETTE}/cook").status_code == 401
    assert anonymous.get("/api/recipes/suggestions").status_code == 401
    assert anonymous.get("/api/recipes/cooks").status_code == 401
