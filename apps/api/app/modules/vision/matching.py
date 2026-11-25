import re
from decimal import Decimal, InvalidOperation

from app.modules.catalog.contracts import Ingredient
from app.modules.vision.contracts import DetectedItem, DetectionKind

_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_LETTERS = str.maketrans({"ي": "ی", "ك": "ک", "ة": "ه"})
_NUMBER = re.compile(r"\d+(?:[./]\d+)?")
_HAS_WORD = re.compile(r"[A-Za-z\u0600-\u06FF]")
_NOISE = ("جمع کل", "قابل پرداخت", "مالیات", "تخفیف", "باقیمانده", "مبلغ", "صندوق", "تاریخ")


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
        ingredient = _find(line, ordered)
        if ingredient is None and any(word in line for word in _NOISE):
            continue
        if ingredient is not None and ingredient.ingredient_id in seen:
            continue
        if ingredient is not None:
            seen.add(ingredient.ingredient_id)
        quantity = _quantity(line)
        detected.append(
            DetectedItem(
                raw_label=line,
                ingredient_id=None if ingredient is None else ingredient.ingredient_id,
                quantity=quantity,
                unit=None if ingredient is None else ingredient.unit,
                confidence=_confidence(ingredient is not None, quantity is not None),
                kind=kind,
            )
        )
    return detected


def _clean(line: str) -> str:
    folded = " ".join(line.translate(_DIGITS).translate(_LETTERS).split())
    return folded.strip(" |-–—:،,")


def _find(line: str, ingredients: list[Ingredient]) -> Ingredient | None:
    folded = line.casefold()
    for ingredient in ingredients:
        if ingredient.name_fa and ingredient.name_fa in line:
            return ingredient
        name_en = (ingredient.name_en or "").casefold()
        if name_en and re.search(rf"(?<![a-z]){re.escape(name_en)}(?![a-z])", folded):
            return ingredient
    return None


def _quantity(line: str) -> Decimal | None:
    matches = _NUMBER.findall(line)
    if not matches:
        return None
    token = matches[-1]
    if "/" in token:
        left, right = token.split("/", 1)
        try:
            qty = Decimal(left) / Decimal(right)
        except (InvalidOperation, ZeroDivisionError):
            return None
    else:
        try:
            qty = Decimal(token)
        except InvalidOperation:
            return None
    if qty <= 0:
        return None
    return qty


def _confidence(named: bool, quantified: bool) -> float:
    if named and quantified:
        return 0.95
    if named:
        return 0.6
    return 0.3
