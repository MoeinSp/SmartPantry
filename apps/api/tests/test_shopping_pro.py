from fastapi.testclient import TestClient

from tests.support import signed_in_client

from app.modules.catalog.seed_data import BY_KEY

EGG = BY_KEY["egg"].ingredient_id
RICE = BY_KEY["rice"].ingredient_id


def _default_list(client: TestClient) -> dict:
    return next(row for row in client.get("/api/shopping/lists").json() if row["is_default"])


def _stock_qty(client: TestClient, ingredient_id: int) -> str | None:
    rows = client.get("/api/pantry/stocks").json()
    return next((row["quantity"] for row in rows if row["ingredient_id"] == ingredient_id), None)


def test_lists_can_be_created_renamed_and_deleted_but_not_the_default() -> None:
    client = signed_in_client()
    made = client.post("/api/shopping/lists", json={"name": "مهمانی", "kind": "party"})
    assert made.status_code == 201, made.text
    list_id = made.json()["list_id"]
    renamed = client.patch(f"/api/shopping/lists/{list_id}", json={"name": "مهمانی جمعه"})
    assert renamed.json()["name"] == "مهمانی جمعه"
    assert client.delete(f"/api/shopping/lists/{list_id}").status_code == 204
    default = _default_list(client)
    assert client.delete(f"/api/shopping/lists/{default['list_id']}").status_code >= 400


def test_a_removed_item_comes_back_with_undo_and_checking_counts() -> None:
    client = signed_in_client()
    list_id = client.post("/api/shopping/lists", json={"name": "هفتگی", "kind": "weekly"}).json()["list_id"]
    item = client.post(f"/api/shopping/lists/{list_id}/items", json={"ingredient_id": RICE, "qty": "2"})
    assert item.status_code == 201, item.text
    item_id = item.json()["item_id"]
    checked = client.patch(f"/api/shopping/items/{item_id}", json={"checked": True})
    assert checked.json()["checked"] is True
    removed = client.delete(f"/api/shopping/items/{item_id}").json()
    assert client.get(f"/api/shopping/lists/{list_id}").json()["items"] == []
    back = client.post(
        f"/api/shopping/lists/{list_id}/items",
        json={"ingredient_id": removed["ingredient_id"], "qty": removed["qty_needed"]},
    )
    assert back.status_code == 201
    assert back.json()["qty_needed"] == "2"


def test_sharing_gives_a_readable_link_until_it_is_revoked() -> None:
    client = signed_in_client()
    list_id = client.post("/api/shopping/lists", json={"name": "هفتگی"}).json()["list_id"]
    client.post(f"/api/shopping/lists/{list_id}/items", json={"ingredient_id": RICE, "qty": "1"})
    share = client.post(f"/api/shopping/lists/{list_id}/share").json()
    assert "هفتگی" in share["text"]
    anonymous = TestClient(client.app)
    seen = anonymous.get(f"/api/shopping/shared/{share['token']}")
    assert seen.status_code == 200
    assert len(seen.json()["items"]) == 1
    client.delete(f"/api/shopping/lists/{list_id}/share")
    assert anonymous.get(f"/api/shopping/shared/{share['token']}").status_code == 404


def test_shortage_to_list_to_purchase_to_pantry_to_spending() -> None:
    """The Phase 6 acceptance cycle, with no item typed in twice."""
    client = signed_in_client()
    cooked = client.post("/api/pantry/cooks", json={"items": [{"ingredient_id": EGG, "qty": "3"}]})
    assert cooked.status_code == 200, cooked.text
    before = _stock_qty(client, EGG)

    default = _default_list(client)
    filled = client.post(f"/api/shopping/lists/{default['list_id']}/fill")
    assert filled.status_code == 200, filled.text
    items = filled.json()["detail"]["items"]
    egg_line = next(row for row in items if row["ingredient_id"] == EGG)

    client.put("/api/shopping/budget", json={"monthly_amount": "1000000"})
    bought = client.post(
        "/api/shopping/purchases",
        json={
            "list_id": default["list_id"],
            "items": [
                {
                    "ingredient_id": EGG,
                    "item_id": egg_line["item_id"],
                    "qty": egg_line["qty_needed"],
                    "unit_price": "40000",
                }
            ],
        },
    )
    assert bought.status_code == 201, bought.text
    purchase = bought.json()
    assert purchase["total"] == str(int(40000 * float(egg_line["qty_needed"])))

    assert _stock_qty(client, EGG) != before
    after = client.get(f"/api/shopping/lists/{default['list_id']}").json()["items"]
    assert all(row["ingredient_id"] != EGG or row["checked"] for row in after)

    history = client.get(f"/api/shopping/prices/{EGG}/history").json()
    assert history["latest"] == "40000"
    assert len(history["points"]) == 1

    budget = client.get("/api/shopping/budget", params={"month": purchase["month"]}).json()
    assert budget["spent"] == purchase["total"]
    assert budget["monthly_amount"] == "1000000"
    assert budget["by_category"]
    months = client.get("/api/shopping/spending", params={"months": 3}).json()
    assert any(row["month"] == purchase["month"] and row["total"] == purchase["total"] for row in months)


def test_a_planned_recipe_fills_the_list_with_what_is_missing() -> None:
    client = signed_in_client()
    recipe = next(row for row in client.get("/api/recipes").json() if row["title"] == "قورمه سبزی")
    list_id = client.post("/api/shopping/lists", json={"name": "مهمانی", "kind": "party"}).json()["list_id"]
    planned = client.post(
        f"/api/shopping/lists/{list_id}/plans", json={"recipe_id": recipe["recipe_id"], "servings": 8}
    )
    assert planned.status_code == 200, planned.text
    assert planned.json()["plans"][0]["servings"] == 8
    filled = client.post(f"/api/shopping/lists/{list_id}/fill").json()
    assert filled["from_recipes"] > 0
    again = client.post(f"/api/shopping/lists/{list_id}/fill").json()
    assert again["added"] == 0
