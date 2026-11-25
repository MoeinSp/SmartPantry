from fastapi.testclient import TestClient

from tests.support import signed_in_client

from app.modules.catalog.seed_data import BY_KEY


def _client() -> TestClient:
    return signed_in_client()


def test_an_empty_list_has_no_basket() -> None:
    client = _client()
    assert client.get("/api/shopping/baskets").json() == []


def test_full_baskets_are_ordered_by_sample_price() -> None:
    client = _client()
    egg = BY_KEY["egg"].ingredient_id
    cooked = client.post("/api/pantry/cooks", json={"items": [{"ingredient_id": egg, "qty": "3"}]})
    assert cooked.status_code == 200
    baskets = client.get("/api/shopping/baskets").json()
    assert [row["store_name"] for row in baskets] == [
        "سوپرمارکت سعادت‌آباد",
        "شهروند ونک",
        "افق کوروش جردن",
    ]
    assert baskets[0]["total_basket_cost"] == "108000"
    assert baskets[0]["chain_brand"] is None
    assert baskets[0]["available_items_count"] == 1
    assert baskets[1]["chain_brand"] == "شهروند"


def test_a_store_that_misses_one_line_is_left_out() -> None:
    client = _client()
    saffron = BY_KEY["saffron"].ingredient_id
    shrimp = BY_KEY["shrimp"].ingredient_id
    for ingredient_id in (saffron, shrimp):
        restocked = client.post(
            "/api/pantry/restocks",
            json={"reason": "MANUAL", "items": [{"ingredient_id": ingredient_id, "qty": "2"}]},
        )
        assert restocked.status_code == 200
        cooked = client.post(
            "/api/pantry/cooks",
            json={"items": [{"ingredient_id": ingredient_id, "qty": "2"}]},
        )
        assert cooked.status_code == 200
    baskets = client.get("/api/shopping/baskets").json()
    assert [row["store_name"] for row in baskets] == ["شهروند ونک"]
    assert baskets[0]["total_basket_cost"] == "321800"
    assert baskets[0]["available_items_count"] == 2
