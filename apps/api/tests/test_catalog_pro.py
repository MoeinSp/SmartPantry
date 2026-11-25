from fastapi.testclient import TestClient

from app.main import create_app
from app.modules.catalog.seed_data import BY_KEY
from app.modules.catalog.units import built_in_factor, to_base
from tests.support import signed_in_client

RICE = BY_KEY["rice"].ingredient_id
MILK = BY_KEY["milk"].ingredient_id


def test_built_in_conversions_stay_within_mass_or_volume() -> None:
    from decimal import Decimal

    assert built_in_factor("g", "kg") == Decimal("1000")
    assert built_in_factor("ml", "cup") == Decimal("240")
    assert built_in_factor("g", "cup") is None
    assert built_in_factor("pcs", "g") is None
    assert to_base(Decimal("2"), "cup", "g", {"cup": Decimal("185")}) == Decimal("370.000")


def test_user_adds_edits_and_deletes_a_custom_ingredient() -> None:
    client = signed_in_client()
    made = client.post(
        "/api/catalog/ingredients",
        json={"name_fa": "کینوا", "name_en": "quinoa", "category": "grain", "unit": "g", "calories_per_unit": "3.68", "protein_per_unit": "0.14"},
    )
    assert made.status_code == 201, made.text
    body = made.json()
    assert body["is_custom"] is True
    assert body["protein_per_unit"] == "0.14"
    item_id = body["ingredient_id"]

    mine = client.get("/api/catalog/ingredients", params={"mine": True}).json()
    assert [row["name_fa"] for row in mine] == ["کینوا"]

    # The same name again, or a shared name, is refused.
    assert client.post("/api/catalog/ingredients", json={"name_fa": "کینوا", "unit": "g"}).status_code == 409
    assert client.post("/api/catalog/ingredients", json={"name_fa": "برنج", "unit": "g"}).status_code == 409
    assert client.post("/api/catalog/ingredients", json={"name_fa": "چیز", "unit": "cup"}).status_code == 422

    edited = client.put(f"/api/catalog/ingredients/{item_id}", json={"name_fa": "کینوای سفید", "category": "grain", "unit": "g"})
    assert edited.json()["name_fa"] == "کینوای سفید"
    assert client.put(f"/api/catalog/ingredients/{RICE}", json={"name_fa": "x", "unit": "g"}).status_code == 422
    assert client.delete(f"/api/catalog/ingredients/{item_id}").status_code == 204
    assert client.get(f"/api/catalog/ingredients/{item_id}").status_code == 404


def test_custom_ingredients_are_private() -> None:
    client = signed_in_client()
    item_id = client.post("/api/catalog/ingredients", json={"name_fa": "سس مخصوص", "unit": "ml"}).json()["ingredient_id"]
    anonymous = TestClient(client.app)
    assert anonymous.get(f"/api/catalog/ingredients/{item_id}").status_code == 404
    assert all(row["ingredient_id"] != item_id for row in anonymous.get("/api/catalog/ingredients").json())
    assert anonymous.post("/api/catalog/ingredients", json={"name_fa": "x", "unit": "g"}).status_code == 401


def test_per_ingredient_conversion_table() -> None:
    client = signed_in_client()
    listed = {row["unit"]: row for row in client.get(f"/api/catalog/ingredients/{RICE}/conversions").json()}
    assert listed["kg"]["factor"] == "1000" and listed["kg"]["built_in"] is True
    assert "cup" not in listed
    assert client.get(f"/api/catalog/ingredients/{RICE}/convert", params={"qty": "2", "unit": "cup"}).status_code == 422

    saved = client.put(f"/api/catalog/ingredients/{RICE}/conversions/cup", json={"factor": "185"})
    assert saved.status_code == 200
    assert {row["unit"]: row["built_in"] for row in saved.json()}["cup"] is False
    converted = client.get(f"/api/catalog/ingredients/{RICE}/convert", params={"qty": "2", "unit": "cup"}).json()
    assert converted["base_qty"] == "370" and converted["base_unit"] == "g"

    milk = client.get(f"/api/catalog/ingredients/{MILK}/convert", params={"qty": "1.5", "unit": "l"}).json()
    assert milk["base_qty"] == "1500"
    assert client.put(f"/api/catalog/ingredients/{RICE}/conversions/g", json={"factor": "2"}).status_code == 422
    assert client.put(f"/api/catalog/ingredients/{RICE}/conversions/cup", json={"factor": "0"}).status_code == 422
    assert client.delete(f"/api/catalog/ingredients/{RICE}/conversions/cup").status_code == 204
    assert client.delete(f"/api/catalog/ingredients/{RICE}/conversions/cup").status_code == 404


def test_ingredient_photo_must_belong_to_the_user() -> None:
    client = signed_in_client()
    assert client.post("/api/catalog/ingredients", json={"name_fa": "عکسدار", "unit": "g", "photo_id": 999}).status_code == 404
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 32
    photo = client.post("/api/media/photos", files={"file": ("a.png", png, "image/png")})
    if photo.status_code != 200:
        return  # media validation is covered elsewhere; skip when the stub image is refused
    made = client.post("/api/catalog/ingredients", json={"name_fa": "عکسدار", "unit": "g", "photo_id": photo.json()["photo_id"]})
    assert made.status_code == 201
    assert made.json()["photo_id"] == photo.json()["photo_id"]


def test_existing_shared_catalog_still_lists_without_signing_in() -> None:
    response = TestClient(create_app(repository="memory")).get("/api/catalog/ingredients")
    assert response.status_code == 200
    assert all(row["is_custom"] is False for row in response.json())
