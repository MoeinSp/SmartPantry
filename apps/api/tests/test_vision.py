import io
from decimal import Decimal
from pathlib import Path

import pytest
from PIL import Image, ImageDraw, ImageFont

from app.modules.catalog.seed_data import BY_KEY, INGREDIENTS
from app.modules.vision.matching import match_text
from app.modules.vision.ocr import OcrTextReader
from tests.support import signed_in_client


def test_persian_digits_fractions_and_longer_names() -> None:
    egg = match_text("تخم‌مرغ ۲", list(INGREDIENTS), "product")
    assert egg[0].ingredient_id == BY_KEY["egg"].ingredient_id
    assert egg[0].quantity == Decimal("2")
    assert egg[0].confidence == 0.95

    milk = match_text("شیر ۱/۲", list(INGREDIENTS), "receipt")
    assert milk[0].quantity == Decimal("0.5")

    herbs = match_text("سبزی قورمه ۲۰۰", list(INGREDIENTS), "scene")
    assert herbs[0].ingredient_id == BY_KEY["stew herbs"].ingredient_id


def test_noise_lines_and_duplicates_are_dropped() -> None:
    text = "تخم‌مرغ 2\nتخم‌مرغ 4\nجمع کل ۱۲۰۰۰۰\n120000\nunknown spice"
    found = match_text(text, list(INGREDIENTS), "receipt")
    assert [item.ingredient_id for item in found] == [BY_KEY["egg"].ingredient_id, None]
    assert found[0].quantity == Decimal("2")
    assert found[1].confidence == 0.3


def test_a_name_without_a_quantity_stays_incomplete() -> None:
    found = match_text("گوجه فرنگی", list(INGREDIENTS), "product")
    assert found[0].ingredient_id == BY_KEY["tomato"].ingredient_id
    assert found[0].quantity is None
    assert found[0].confidence == 0.6


def test_a_printed_english_label_is_matched_without_changing_stock() -> None:
    if not OcrTextReader().available:
        pytest.skip("ocr engine is not installed")
    font_path = Path(r"C:\Windows\Fonts\tahoma.ttf")
    if not font_path.is_file():
        pytest.skip("label font is not installed")
    image = Image.new("RGB", (640, 180), "white")
    ImageDraw.Draw(image).text((24, 50), "egg 2", fill="black", font=ImageFont.truetype(str(font_path), 64))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    client = signed_in_client()
    upload = client.post("/api/media/photos", files={"file": ("label.png", buffer.getvalue(), "image/png")})
    assert upload.status_code == 200
    inspection = client.post(
        "/api/vision/inspections",
        json={"photo_id": upload.json()["photo_id"], "kind": "product"},
    )
    assert inspection.status_code == 200
    body = inspection.json()
    assert body["status"] == "ready"
    assert body["items"][0]["name_fa"] == "تخم‌مرغ"
    assert body["items"][0]["quantity"] == "2"
    stocks = client.get("/api/pantry/stocks").json()
    egg = next(row for row in stocks if row["ingredient_id"] == BY_KEY["egg"].ingredient_id)
    assert egg["quantity"] == "6"


def test_english_names_do_not_match_inside_other_words() -> None:
    found = match_text("price 10\nrice 2", list(INGREDIENTS), "receipt")
    assert [item.ingredient_id for item in found] == [None, BY_KEY["rice"].ingredient_id]


def test_units_are_converted_to_the_ingredient_unit() -> None:
    rice = match_text("برنج ۲ کیلو", list(INGREDIENTS), "receipt")
    assert rice[0].ingredient_id == BY_KEY["rice"].ingredient_id
    assert rice[0].quantity == Decimal("2000")

    milk = match_text("شیر 1.5 لیتر", list(INGREDIENTS), "receipt")
    assert milk[0].quantity == Decimal("1500")

    # Grams can't become pieces, so the quantity is left for the user.
    eggs = match_text("تخم مرغ 500 گرم", list(INGREDIENTS), "receipt")
    assert eggs[0].ingredient_id == BY_KEY["egg"].ingredient_id
    assert eggs[0].quantity is None


def test_receipt_prices_are_not_quantities() -> None:
    found = match_text("ماست ۹۰۰ گرم ۸۵٬۰۰۰\nنان 3 x 12000\nپنیر 250000", list(INGREDIENTS), "receipt")
    yogurt, bread, cheese = found
    assert (yogurt.quantity, yogurt.price) == (Decimal("900"), Decimal("85000"))
    assert (bread.quantity, bread.price) == (Decimal("3"), Decimal("12000"))
    assert (cheese.quantity, cheese.price) == (None, Decimal("250000"))


def test_misspelled_names_match_with_lower_confidence() -> None:
    found = match_text("زعفرن 2", list(INGREDIENTS), "receipt")
    assert found[0].ingredient_id == BY_KEY["saffron"].ingredient_id
    assert 0.3 < found[0].confidence < 0.95


def test_half_space_and_arabic_letters_are_folded() -> None:
    found = match_text("سيب‌زميني 4", list(INGREDIENTS), "receipt")
    assert found[0].ingredient_id == BY_KEY["potato"].ingredient_id
    assert found[0].quantity == Decimal("4")
