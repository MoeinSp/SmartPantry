from decimal import Decimal
from typing import Literal, Protocol

from pydantic import BaseModel

from app.modules.catalog.contracts import IngredientCatalog
from app.modules.media.contracts import PhotoStore
from app.modules.media.images import require_image
from app.modules.vision.contracts import DetectedItem, DetectionKind
from app.modules.vision.matching import match_text
from app.modules.vision.providers import provider_label
from app.shared.errors import BadRequestError, NotFoundError
from app.shared.numbers import exact_number

InspectionStatus = Literal["ready", "partial", "empty"]


class TextReader(Protocol):
    def read(self, content: bytes) -> str:
        """Text found in the image. Empty when nothing was read."""


class CandidateOut(BaseModel):
    raw_label: str
    ingredient_id: int | None
    name_fa: str | None
    quantity: str | None
    unit: str | None
    confidence: str
    price: str | None = None


class InspectionOut(BaseModel):
    photo_id: int
    kind: DetectionKind
    status: InspectionStatus
    note: str
    provider: str = "none"
    items: list[CandidateOut]


class VisionService:
    def __init__(
        self,
        photos: PhotoStore,
        catalog: IngredientCatalog,
        reader: TextReader | None = None,
    ) -> None:
        self._photos = photos
        self._catalog = catalog
        self._reader = reader

    def inspect(self, user_id: int, photo_id: int, kind: DetectionKind) -> InspectionOut:
        photo = self._photos.get(photo_id)
        if photo is None or photo.user_id != user_id:
            raise NotFoundError("photo not found")
        try:
            require_image(photo.content, photo.content_type)
        except BadRequestError as exc:
            raise BadRequestError("file is not an image") from exc
        text, failed = self._read(photo.content)
        items = [_candidate(detected, self._catalog) for detected in match_text(text, self._catalog.list_ingredients(), kind)]
        status, note = _status(kind, items, failed)
        return InspectionOut(
            photo_id=photo_id,
            kind=kind,
            status=status,
            note=note,
            provider=provider_label(self._reader),
            items=items,
        )

    def _read(self, content: bytes) -> tuple[str, bool]:
        if self._reader is None:
            return "", True
        try:
            return self._reader.read(content), False
        except Exception:
            return "", True


def _candidate(detected: DetectedItem, catalog: IngredientCatalog) -> CandidateOut:
    ingredient = None if detected.ingredient_id is None else catalog.get_ingredient(detected.ingredient_id)
    return CandidateOut(
        raw_label=detected.raw_label,
        ingredient_id=None if ingredient is None else ingredient.ingredient_id,
        name_fa=None if ingredient is None else ingredient.name_fa,
        quantity=exact_number(detected.quantity),
        unit=None if ingredient is None else ingredient.unit,
        confidence=exact_number(Decimal(str(detected.confidence))) or "0",
        price=exact_number(detected.price),
    )


def _status(kind: DetectionKind, items: list[CandidateOut], failed: bool) -> tuple[InspectionStatus, str]:
    scene = " وزن از روی عکس حدس زده نمی‌شود." if kind == "scene" else ""
    if failed and not items:
        return "empty", "خواندن متن عکس ممکن نشد. قلم‌ها را خودت اضافه کن. تا تأیید تو موجودی عوض نمی‌شود." + scene
    if not items:
        return "empty", "متنی از مواد در عکس پیدا نشد. قلم‌ها را خودت اضافه کن. تا تأیید تو موجودی عوض نمی‌شود." + scene
    incomplete = any(item.ingredient_id is None or item.quantity is None for item in items)
    if incomplete:
        return "partial", "بعضی سطرها ماده یا مقدار قطعی ندارند. قبل از ثبت آن‌ها را کامل کن." + scene
    return "ready", "سطرها با کاتالوگ جور شد. مقدارها را چک کن و بعد ثبت کن." + scene
