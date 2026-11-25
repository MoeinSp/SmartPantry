from decimal import Decimal

from fastapi.testclient import TestClient

from tests.support import signed_in_client


def _client() -> TestClient:
    return signed_in_client()


def test_lists_ingredients_and_filters_by_category() -> None:
    client = _client()
    all_items = client.get("/api/catalog/ingredients")
    assert all_items.status_code == 200
    names = [item["name_fa"] for item in all_items.json()]
    assert "تخم‌مرغ" in names
    assert names == sorted(names)

    dairy = client.get("/api/catalog/ingredients", params={"category": "dairy"})
    dairy_names = {item["name_fa"] for item in dairy.json()}
    assert "تخم‌مرغ" in dairy_names
    assert "مرغ" not in dairy_names

    unknown = client.get("/api/catalog/ingredients", params={"category": "fruit"})
    assert unknown.status_code == 422


def test_ingredient_detail_and_missing() -> None:
    client = _client()
    found = client.get("/api/catalog/ingredients/1")
    assert found.status_code == 200
    assert found.json()["name_en"] == "egg"
    assert found.json()["calories_per_unit"] == "78"
    assert client.get("/api/catalog/ingredients/9999").status_code == 404


def test_lists_fifty_recipes_and_filters_by_cook_time() -> None:
    client = _client()
    listed = client.get("/api/recipes")
    assert listed.status_code == 200
    body = listed.json()
    assert len(body) == 50
    percentages = [Decimal(item["match_percentage"]) for item in body]
    assert percentages == sorted(percentages, reverse=True)
    titles = [item["title"] for item in body]
    assert titles.index("املت گوجه فرنگی") < titles.index("قورمه سبزی")

    quick = client.get("/api/recipes", params={"max_cook_time_min": 0})
    assert {item["title"] for item in quick.json()} == {"ماست و خیار", "سالاد شیرازی", "سالاد کاهو"}
    assert client.get("/api/recipes", params={"max_cook_time_min": -1}).status_code == 422


def test_recipe_detail_names_ingredients() -> None:
    client = _client()
    response = client.get("/api/recipes/1")
    assert response.status_code == 200
    body = response.json()
    assert body["title"] == "املت گوجه فرنگی"
    by_name = {item["name_fa"]: item for item in body["items"]}
    assert by_name["تخم‌مرغ"]["required_qty"] == "2"
    assert by_name["تخم‌مرغ"]["on_hand_qty"] == "6"
    assert by_name["تخم‌مرغ"]["unit"] == "pcs"
    assert by_name["فلفل سیاه"]["is_optional"] is True
    assert client.get("/api/recipes/9999").status_code == 404


def test_store_prices_leave_gaps_between_stores() -> None:
    client = _client()
    stores = client.get("/api/shopping/stores")
    assert stores.status_code == 200
    assert len(stores.json()) == 3

    jordan = client.get("/api/shopping/stores/2/prices")
    names = {item["name_fa"] for item in jordan.json()}
    assert "میگو" not in names
    assert "زعفران" in names

    local = client.get("/api/shopping/stores/3/prices")
    local_names = {item["name_fa"] for item in local.json()}
    assert "زعفران" not in local_names
    assert "میگو" in local_names
    assert client.get("/api/shopping/stores/99/prices").status_code == 404
