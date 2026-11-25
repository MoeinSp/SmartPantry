import io
from decimal import Decimal

from fastapi.testclient import TestClient
from PIL import Image

from app.modules.catalog.seed_data import BY_KEY, INGREDIENTS
from app.modules.vision.matching import match_text
from app.modules.vision.service import VisionService
from app.modules.media.memory import MemoryPhotoStore
from app.modules.catalog.memory import MemoryIngredientCatalog
from tests.support import signed_in_client


def _client() -> TestClient:
    return signed_in_client()


def _png() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (2, 2), "white").save(buffer, format="PNG")
    return buffer.getvalue()


def _qty(client: TestClient, name: str) -> str:
    ingredient_id = BY_KEY[name].ingredient_id
    stocks = client.get("/api/pantry/stocks").json()
    return next(row["quantity"] for row in stocks if row["ingredient_id"] == ingredient_id)


def test_seeded_pantry_covers_omelette_and_part_of_ghormeh() -> None:
    client = _client()
    assert _qty(client, "egg") == "6"
    recipes = {row["title"]: row for row in client.get("/api/recipes").json()}
    assert recipes["املت گوجه فرنگی"]["match_percentage"] == "100"
    assert recipes["املت گوجه فرنگی"]["available_items"] == 4
    ghormeh = recipes["قورمه سبزی"]
    assert ghormeh["available_items"] == 3
    assert ghormeh["total_needed"] == 8
    assert ghormeh["match_percentage"] == "37.5"


def test_cook_opens_one_shopping_line_and_does_not_stack_it() -> None:
    client = _client()
    egg = BY_KEY["egg"].ingredient_id
    first = client.post("/api/pantry/cooks", json={"items": [{"ingredient_id": egg, "qty": "3"}]})
    assert first.status_code == 200
    assert _qty(client, "egg") == "3"
    ledger = client.get("/api/pantry/transactions").json()
    assert ledger[0]["name_fa"] == "تخم‌مرغ"
    assert ledger[0]["delta_qty"] == "-3"
    assert ledger[0]["reason"] == "PHOTO_COOK"
    lines = client.get("/api/shopping/lines").json()
    assert lines == [
        {
            "ingredient_id": egg,
            "name_fa": "تخم‌مرغ",
            "unit": "pcs",
            "qty_needed": "8",
            "is_auto_generated": True,
        }
    ]

    second = client.post("/api/pantry/cooks", json={"items": [{"ingredient_id": egg, "qty": "1"}]})
    assert second.status_code == 200
    assert _qty(client, "egg") == "2"
    assert client.get("/api/shopping/lines").json()[0]["qty_needed"] == "8"

    bought = client.post(f"/api/shopping/lines/{egg}/bought")
    assert bought.status_code == 200
    assert bought.json() == []


def test_a_recipe_cook_records_the_recipe_on_the_ledger() -> None:
    client = _client()
    recipe = client.get("/api/recipes/1").json()
    items = [
        {"ingredient_id": item["ingredient_id"], "qty": item["required_qty"]}
        for item in recipe["items"]
        if not item["is_optional"]
    ]
    cooked = client.post("/api/pantry/cooks", json={"recipe_id": 1, "items": items})
    assert cooked.status_code == 200
    ledger = client.get("/api/pantry/transactions").json()
    assert ledger[0]["recipe_id"] == 1
    assert ledger[0]["reason"] == "PHOTO_COOK"
    assert _qty(client, "egg") == "4"


def test_insufficient_cook_leaves_stock_unchanged() -> None:
    client = _client()
    egg = BY_KEY["egg"].ingredient_id
    response = client.post("/api/pantry/cooks", json={"items": [{"ingredient_id": egg, "qty": "100"}]})
    assert response.status_code == 409
    assert _qty(client, "egg") == "6"
    assert client.get("/api/shopping/lines").json() == []
    assert client.get("/api/pantry/transactions").json() == []


def test_receipt_confirmation_is_what_changes_stock() -> None:
    client = _client()
    upload = client.post(
        "/api/media/photos",
        files={"file": ("receipt.png", _png(), "image/png")},
    )
    assert upload.status_code == 200
    photo_id = upload.json()["photo_id"]
    inspection = client.post(
        "/api/vision/inspections",
        json={"photo_id": photo_id, "kind": "receipt"},
    )
    assert inspection.status_code == 200
    body = inspection.json()
    assert body["items"] == []
    assert body["status"] == "empty"
    assert "تأیید" in body["note"]
    assert _qty(client, "tomato") == "4"

    confirmed = client.post(
        "/api/pantry/restocks",
        json={
            "photo_id": photo_id,
            "reason": "RECEIPT",
            "items": [{"ingredient_id": BY_KEY["tomato"].ingredient_id, "qty": "2"}],
        },
    )
    assert confirmed.status_code == 200
    assert _qty(client, "tomato") == "6"


def test_text_in_a_photo_becomes_catalog_candidates_without_writing_stock() -> None:
    photos = MemoryPhotoStore()
    photo = photos.save(1, "image/png", _png())

    class Reader:
        def read(self, content: bytes) -> str:
            return "تخم‌مرغ 2\nunknown spice"

    inspection = VisionService(photos, MemoryIngredientCatalog(), Reader()).inspect(1, photo.photo_id, "product")
    assert inspection.items[0].ingredient_id == BY_KEY["egg"].ingredient_id
    assert inspection.items[0].quantity == "2"
    assert inspection.items[1].ingredient_id is None
    assert match_text("شیر 1/2", list(INGREDIENTS), "receipt")[0].quantity == Decimal("0.5")


def test_rejects_a_non_image_and_an_unknown_user() -> None:
    client = _client()
    rejected = client.post(
        "/api/media/photos",
        files={"file": ("note.txt", b"hello", "text/plain")},
    )
    assert rejected.status_code == 422
    anonymous = TestClient(client.app)
    assert anonymous.get("/api/pantry/stocks").status_code == 401
