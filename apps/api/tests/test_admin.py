from typing import get_args

from fastapi.testclient import TestClient

from app.modules.admin.schemas import Category, Unit
from app.modules.catalog.contracts import CATEGORIES, UNITS
from app.shared.users import DEMO_USER_ID
from tests.support import signed_in_client


def _admin_client() -> TestClient:
    client = signed_in_client()
    client.app.state.admin._accounts.set_admin(DEMO_USER_ID, True)
    return client


def _register(client: TestClient, email: str, name: str = "Someone") -> int:
    other = TestClient(client.app)
    response = other.post(
        "/api/identity/register",
        json={"email": email, "password": "someone-password-1", "display_name": name},
    )
    assert response.status_code == 200, response.text
    return response.json()["user_id"]


def test_admin_routes_need_an_admin_account() -> None:
    client = signed_in_client()
    assert client.get("/api/identity/me").json()["is_admin"] is False
    assert client.get("/api/admin/overview").status_code == 403
    assert client.put("/api/admin/stores/1/prices/1", json={"unit_price": "1"}).status_code == 403

    anonymous = TestClient(client.app)
    assert anonymous.get("/api/admin/overview").status_code == 401


def test_overview_counts_accounts_stores_and_prices() -> None:
    client = _admin_client()
    assert client.get("/api/identity/me").json()["is_admin"] is True
    _register(client, "fresh@example.com")

    body = client.get("/api/admin/overview").json()

    assert body["users_total"] == 2
    assert body["users_today"] == 2
    assert body["stores"] == 3
    assert body["prices"] > 0
    assert body["shared_ingredients"] > 0


def test_a_price_set_by_the_admin_is_what_every_user_sees() -> None:
    client = _admin_client()
    rows = client.get("/api/admin/stores/1/prices").json()
    rice = next(row for row in rows if row["name_en"] == "rice")

    saved = client.put(f"/api/admin/stores/1/prices/{rice['ingredient_id']}", json={"unit_price": "275.5"})

    assert saved.status_code == 200, saved.text
    assert saved.json()["unit_price"] == "275.5"
    public = client.get("/api/shopping/stores/1/prices").json()
    assert next(row for row in public if row["ingredient_id"] == rice["ingredient_id"])["unit_price"] == "275.5"


def test_bulk_prices_are_all_or_nothing_and_null_removes_one() -> None:
    client = _admin_client()
    rows = client.get("/api/admin/stores/2/prices").json()
    priced = [row for row in rows if row["unit_price"] is not None]
    first, second = priced[0], priced[1]

    refused = client.put(
        "/api/admin/stores/2/prices",
        json={"prices": [{"ingredient_id": first["ingredient_id"], "unit_price": "1"}, {"ingredient_id": 999999, "unit_price": "1"}]},
    )
    assert refused.status_code == 422
    after = {row["ingredient_id"]: row["unit_price"] for row in client.get("/api/admin/stores/2/prices").json()}
    assert after[first["ingredient_id"]] == first["unit_price"]

    done = client.put(
        "/api/admin/stores/2/prices",
        json={"prices": [{"ingredient_id": first["ingredient_id"], "unit_price": "99"}, {"ingredient_id": second["ingredient_id"], "unit_price": None}]},
    )
    assert done.json() == {"saved": 1, "removed": 1}
    after = {row["ingredient_id"]: row["unit_price"] for row in client.get("/api/admin/stores/2/prices").json()}
    assert after[first["ingredient_id"]] == "99"
    assert after[second["ingredient_id"]] is None


def test_negative_price_and_unknown_store_are_refused() -> None:
    client = _admin_client()
    assert client.put("/api/admin/stores/1/prices/1", json={"unit_price": "-5"}).status_code == 422
    assert client.get("/api/admin/stores/4040/prices").status_code == 404


def test_stores_can_be_added_renamed_and_removed() -> None:
    client = _admin_client()
    made = client.post("/api/admin/stores", json={"name": "  اسنپ‌مارکت  ", "chain_brand": ""})
    assert made.status_code == 201, made.text
    store = made.json()
    assert store == {"store_id": store["store_id"], "name": "اسنپ‌مارکت", "chain_brand": None, "price_count": 0}

    renamed = client.patch(f"/api/admin/stores/{store['store_id']}", json={"name": "اکالا", "chain_brand": "اکالا"})
    assert renamed.json()["name"] == "اکالا"
    assert any(row["name"] == "اکالا" for row in client.get("/api/shopping/stores").json())

    assert client.delete(f"/api/admin/stores/{store['store_id']}").status_code == 204
    assert client.delete(f"/api/admin/stores/{store['store_id']}").status_code == 404


def test_shared_ingredients_can_be_added_and_edited() -> None:
    client = _admin_client()
    body = {"name_fa": "زرشک", "name_en": "barberry", "category": "spice", "unit": "g", "default_shelf_life_days": 365}
    made = client.post("/api/admin/ingredients", json=body)
    assert made.status_code == 201, made.text
    item = made.json()

    edited = client.put(f"/api/admin/ingredients/{item['ingredient_id']}", json={**body, "calories_per_unit": "3.16"})
    assert edited.json()["calories_per_unit"] == "3.16"
    catalog = client.get("/api/catalog/ingredients").json()
    assert any(row["ingredient_id"] == item["ingredient_id"] and row["name_fa"] == "زرشک" for row in catalog)

    assert client.post("/api/admin/ingredients", json={**body, "unit": "box"}).status_code == 422


def test_users_can_be_searched_promoted_and_deleted() -> None:
    client = _admin_client()
    other = _register(client, "sara@example.com", "Sara")

    found = client.get("/api/admin/users", params={"q": "sara"}).json()
    assert found["total"] == 1
    assert found["items"][0]["user_id"] == other

    assert client.patch(f"/api/admin/users/{other}", json={"is_admin": True}).json()["is_admin"] is True
    assert client.delete(f"/api/admin/users/{other}").status_code == 204
    assert client.get("/api/admin/users", params={"q": "sara"}).json()["total"] == 0


def test_an_admin_cannot_lock_themself_out() -> None:
    client = _admin_client()
    assert client.patch(f"/api/admin/users/{DEMO_USER_ID}", json={"is_admin": False}).status_code == 422
    assert client.delete(f"/api/admin/users/{DEMO_USER_ID}").status_code == 422
    assert client.get("/api/admin/overview").status_code == 200


def test_admin_category_and_unit_lists_match_the_catalog() -> None:
    assert set(get_args(Category)) == set(CATEGORIES)
    assert set(get_args(Unit)) == set(UNITS)
