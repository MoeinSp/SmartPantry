"""Turns OCR text into candidate pantry lines.

Each line is matched to a catalog ingredient (exact first, then fuzzy), and its
quantity is read with the unit printed next to it and converted to the
ingredient's unit. On receipts a number with thousands separators, or the
largest of several numbers, is taken as the price, not the quantity.
"""

import re
from decimal import Decimal, InvalidOperation
from difflib import SequenceMatcher

from app.modules.catalog.contracts import Ingredient
from app.modules.vision.contracts import DetectedItem, DetectionKind

_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_LETTERS = str.maketrans({"ي": "ی", "ى": "ی", "ك": "ک", "ة": "ه", "ۀ": "ه", "أ": "ا", "إ": "ا", "ـ": None})
_ZWNJ = "‌"
_HAS_WORD = re.compile(r"[A-Za-z؀-ۿ]")
_PERSIAN = re.compile(r"[؀-ۿ]+")
_NOISE = (
    "جمع کل",
    "جمع",
    "قابل پرداخت",
    "مالیات",
    "تخفیف",
    "باقیمانده",
    "مبلغ",
    "صندوق",
    "تاریخ",
    "فاکتور",
    "شماره",
    "تلفن",
    "total",
)
# A price: digits grouped by thousands separators, e.g. 45,000 or ۴۵٬۰۰۰.
_PRICE = re.compile(r"(?<![\d.])\d{1,3}(?:[,٬،]\d{3})+(?![\d])")
_NUMBER = re.compile(r"\d+(?:[./]\d+)?")
# Unit words and their factor to the base unit (g, ml or pcs).
_UNITS: tuple[tuple[str, str, Decimal], ...] = (
    ("کیلوگرم", "g", Decimal(1000)),
    ("کیلو", "g", Decimal(1000)),
    ("kg", "g", Decimal(1000)),
    ("گرم", "g", Decimal(1)),
    ("gr", "g", Decimal(1)),
    ("g", "g", Decimal(1)),
    ("میلی لیتر", "ml", Decimal(1)),
    ("میلیلیتر", "ml", Decimal(1)),
    ("سی سی", "ml", Decimal(1)),
    ("سیسی", "ml", Decimal(1)),
    ("ml", "ml", Decimal(1)),
    ("لیتر", "ml", Decimal(1000)),
    ("l", "ml", Decimal(1000)),
    ("عدد", "pcs", Decimal(1)),
    ("دانه", "pcs", Decimal(1)),
    ("بسته", "pcs", Decimal(1)),
    ("pcs", "pcs", Decimal(1)),
)
_UNIT_WORDS = "|".join(re.escape(word) for word, _, _ in sorted(_UNITS, key=lambda row: len(row[0]), reverse=True))
_WITH_UNIT = re.compile(rf"(\d+(?:[./]\d+)?)\s*({_UNIT_WORDS})(?![A-Za-z؀-ۿ])", re.IGNORECASE)
_TIMES = re.compile(r"(?:[x×*]\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*[x×*])", re.IGNORECASE)
_FUZZY_FLOOR = 0.8


def match_text(text: str, ingredients: list[Ingredient], kind: DetectionKind) -> list[DetectedItem]:
    ordered = sorted(
        ingredients,
        key=lambda item: max(len(item.name_fa), len(item.name_en or "")),
        reverse=True,
    )
    detected: list[DetectedItem] = []
    seen: set[int] = set()
    for raw_line in text.splitlines():
        line = _clean(raw_line)
        if not line or not _HAS_WORD.search(line):
            continue
        ingredient, score = _find(line, ordered)
        if score < 1.0 and _is_noise(line):
            continue
        if ingredient is not None and ingredient.ingredient_id in seen:
            continue
        if ingredient is not None:
            seen.add(ingredient.ingredient_id)
        quantity, price = _amounts(line, None if ingredient is None else ingredient.unit, kind)
        detected.append(
            DetectedItem(
                raw_label=line,
                ingredient_id=None if ingredient is None else ingredient.ingredient_id,
                quantity=quantity,
                unit=None if ingredient is None else ingredient.unit,
                confidence=_confidence(score, quantity is not None),
                kind=kind,
                price=price,
            )
        )
    return detected


def normalize(text: str) -> str:
    """Latin digits, Persian letters, no tatweel, single spaces."""
    return " ".join(text.translate(_DIGITS).translate(_LETTERS).split())


def _clean(line: str) -> str:
    return normalize(line).strip(" |-–—:،,.")


def _key(text: str) -> str:
    """Spelling-insensitive form: no spaces or half-spaces, lower case."""
    return text.replace(_ZWNJ, "").replace(" ", "").casefold()


def _is_noise(line: str) -> bool:
    folded = line.casefold()
    return any(word in folded for word in _NOISE)


def _find(line: str, ingredients: list[Ingredient]) -> tuple[Ingredient | None, float]:
    """The ingredient on the line and how sure the match is (1.0 for exact)."""
    folded = line.casefold()
    compact = _key(line)
    for ingredient in ingredients:
        name_fa = _key(normalize(ingredient.name_fa))
        if name_fa and name_fa in compact:
            return ingredient, 1.0
        name_en = (ingredient.name_en or "").casefold()
        if name_en and re.search(rf"(?<![a-z]){re.escape(name_en)}(?![a-z])", folded):
            return ingredient, 1.0
    return _fuzzy(line, ingredients)


def _fuzzy(line: str, ingredients: list[Ingredient]) -> tuple[Ingredient | None, float]:
    # Persian only: OCR misreads Persian letters, while short English words
    # ("price" against "rice") are too close to tell apart safely.
    words = [word for word in re.split(r"[\s\d.,/×x*()\-]+", line.replace(_ZWNJ, " ")) if _PERSIAN.fullmatch(word)]
    if not words:
        return None, 0.0
    best: Ingredient | None = None
    best_score = 0.0
    for ingredient in ingredients:
        for name in (normalize(ingredient.name_fa),):
            target = _key(name)
            if len(target) < 3:
                continue
            size = max(1, len(name.split()))
            for start in range(len(words)):
                window = _key(" ".join(words[start : start + size]))
                if len(window) < 3 or abs(len(window) - len(target)) > 2:
                    continue
                score = SequenceMatcher(None, window.casefold(), target).ratio()
                if score > best_score:
                    best, best_score = ingredient, score
    if best is None or best_score < _FUZZY_FLOOR:
        return None, 0.0
    return best, best_score


def _amounts(line: str, unit: str | None, kind: DetectionKind) -> tuple[Decimal | None, Decimal | None]:
    """(quantity in the ingredient's unit, price) read from one line."""
    price: Decimal | None = None
    rest = line
    priced = _PRICE.findall(rest)
    if priced:
        price = _decimal(re.sub(r"[,٬،]", "", priced[-1]))
        rest = _PRICE.sub(" ", rest)

    with_unit = _WITH_UNIT.search(rest)
    if with_unit is not None:
        value = _decimal(with_unit.group(1))
        base, factor = _unit(with_unit.group(2))
        if value is None or value <= 0:
            return None, price
        return _convert(value * factor, base, unit), price

    times = _TIMES.search(rest)
    if times is not None:
        value = _decimal(times.group(1) or times.group(2))
        rest = _TIMES.sub(" ", rest)
        if kind == "receipt" and price is None:
            price = _largest_price(rest)
        return (value if value is not None and value > 0 else None), price

    numbers = [n for n in (_decimal(token) for token in _NUMBER.findall(rest)) if n is not None and n > 0]
    if not numbers:
        return None, price
    if kind == "receipt" and price is None and len(numbers) > 1:
        largest = max(numbers)
        if largest >= 1000:
            price = largest
            numbers.remove(largest)
    if kind == "receipt" and len(numbers) == 1 and numbers[0] >= 1000 and price is None:
        # One big bare number on a receipt line is the price, not 1000 eggs.
        return None, numbers[0]
    return numbers[-1] if price is not None or len(numbers) == 1 else numbers[0], price


def _largest_price(rest: str) -> Decimal | None:
    numbers = [n for n in (_decimal(token) for token in _NUMBER.findall(rest)) if n is not None]
    big = [n for n in numbers if n >= 1000]
    return max(big) if big else None


def _unit(word: str) -> tuple[str, Decimal]:
    lowered = word.casefold()
    for name, base, factor in _UNITS:
        if name == lowered:
            return base, factor
    return "pcs", Decimal(1)


def _convert(amount: Decimal, base: str, unit: str | None) -> Decimal | None:
    """The amount in the ingredient's unit, or None when the units don't mix."""
    if unit is None or unit == base:
        return amount
    return None


def _decimal(token: str) -> Decimal | None:
    if "/" in token:
        left, right = token.split("/", 1)
        try:
            return Decimal(left) / Decimal(right)
        except (InvalidOperation, ZeroDivisionError):
            return None
    try:
        return Decimal(token)
    except InvalidOperation:
        return None


def _confidence(score: float, quantified: bool) -> float:
    if score <= 0:
        return 0.3
    if score >= 1.0:
        return 0.95 if quantified else 0.6
    # Fuzzy names are never as sure as exact ones.
    scaled = round(0.85 * score, 2) if quantified else round(0.55 * score, 2)
    return min(scaled, 0.85)
