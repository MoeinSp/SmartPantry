from decimal import Decimal, InvalidOperation

from app.modules.catalog import units
from app.modules.catalog.contracts import (
    CATEGORIES,
    MEASURES,
    UNITS,
    Ingredient,
    IngredientCatalog,
    IngredientDraft,
)
from app.modules.catalog.schemas import ConversionOut, ConvertOut, IngredientIn, IngredientOut
from app.modules.media.contracts import PhotoStore
from app.shared.errors import BadRequestError, ConflictError, NotFoundError
from app.shared.numbers import exact_number


class CatalogService:
    def __init__(self, catalog: IngredientCatalog, photos: PhotoStore | None = None) -> None:
        self._catalog = catalog
        self._photos = photos

    # ---- reads -----------------------------------------------------------

    def list_ingredients(self, category: str | None, user_id: int | None = None) -> list[IngredientOut]:
        if category is not None and category not in CATEGORIES:
            raise BadRequestError("unknown category")
        return [IngredientOut.from_record(item) for item in self._catalog.list_ingredients(category, user_id)]

    def get_ingredient(self, ingredient_id: int, user_id: int | None = None) -> IngredientOut:
        return IngredientOut.from_record(self._visible(ingredient_id, user_id))

    # ---- custom ingredients ---------------------------------------------

    def add_custom(self, user_id: int, body: IngredientIn) -> IngredientOut:
        draft = self._draft(user_id, body, skip=None)
        return IngredientOut.from_record(self._catalog.add_custom(user_id, draft))

    def update_custom(self, user_id: int, ingredient_id: int, body: IngredientIn) -> IngredientOut:
        self._owned(ingredient_id, user_id)
        draft = self._draft(user_id, body, skip=ingredient_id)
        return IngredientOut.from_record(self._catalog.update_custom(ingredient_id, draft))

    def delete_custom(self, user_id: int, ingredient_id: int) -> None:
        self._owned(ingredient_id, user_id)
        if not self._catalog.delete_custom(ingredient_id):
            raise ConflictError("این ماده در موجودی، دستور یا لیست خرید استفاده شده است")

    # ---- unit conversions ------------------------------------------------

    def list_conversions(self, ingredient_id: int, user_id: int | None) -> list[ConversionOut]:
        item = self._visible(ingredient_id, user_id)
        stored = self._catalog.conversions(ingredient_id)
        return [
            ConversionOut(unit=unit, factor=exact_number(factor) or "0", built_in=unit not in stored)
            for unit, factor in units.factors(item.unit, stored).items()
        ]

    def set_conversion(self, user_id: int, ingredient_id: int, unit: str, factor_text: str) -> list[ConversionOut]:
        item = self._visible(ingredient_id, user_id)
        if unit not in MEASURES:
            raise BadRequestError("unknown unit")
        if unit == item.unit:
            raise BadRequestError("the base unit always converts to itself")
        self._catalog.set_conversion(ingredient_id, unit, _positive(factor_text, "factor"))
        return self.list_conversions(ingredient_id, user_id)

    def remove_conversion(self, user_id: int, ingredient_id: int, unit: str) -> None:
        self._visible(ingredient_id, user_id)
        if not self._catalog.remove_conversion(ingredient_id, unit):
            raise NotFoundError("conversion not found")

    def convert(self, ingredient_id: int, qty_text: str, unit: str, user_id: int | None) -> ConvertOut:
        item = self._visible(ingredient_id, user_id)
        qty = _positive(qty_text, "quantity")
        base_qty = self.to_base(item, qty, unit)
        return ConvertOut(
            ingredient_id=ingredient_id,
            qty=exact_number(qty) or "0",
            unit=unit,
            base_qty=exact_number(base_qty) or "0",
            base_unit=item.unit,
        )

    def to_base(self, item: Ingredient, qty: Decimal, unit: str) -> Decimal:
        """qty of `unit` in the ingredient's base unit. Raises when no conversion is known."""
        if unit not in MEASURES:
            raise BadRequestError("unknown unit")
        converted = units.to_base(qty, unit, item.unit, self._catalog.conversions(item.ingredient_id))
        if converted is None:
            raise BadRequestError(f"no conversion from {unit} to {item.unit} for {item.name_fa}")
        return converted

    # ---- helpers -----------------------------------------------------------

    def _visible(self, ingredient_id: int, user_id: int | None) -> Ingredient:
        record = self._catalog.get_ingredient(ingredient_id)
        if record is None or (record.owner_id is not None and record.owner_id != user_id):
            raise NotFoundError("ingredient not found")
        return record

    def _owned(self, ingredient_id: int, user_id: int) -> Ingredient:
        record = self._visible(ingredient_id, user_id)
        if record.owner_id is None:
            raise BadRequestError("only custom ingredients can be changed")
        return record

    def _draft(self, user_id: int, body: IngredientIn, skip: int | None) -> IngredientDraft:
        name = body.name_fa.strip()
        if not name:
            raise BadRequestError("name is required")
        if body.category not in CATEGORIES:
            raise BadRequestError("unknown category")
        if body.unit not in UNITS:
            raise BadRequestError("unknown unit")
        taken = {
            item.name_fa.casefold()
            for item in self._catalog.list_ingredients(None, user_id)
            if item.ingredient_id != skip
        }
        if name.casefold() in taken:
            raise ConflictError("ماده‌ای با این نام وجود دارد")
        if body.photo_id is not None:
            photo = self._photos.get(body.photo_id) if self._photos is not None else None
            if photo is None or photo.user_id != user_id:
                raise NotFoundError("photo not found")
        return IngredientDraft(
            name_fa=name,
            name_en=(body.name_en or "").strip() or None,
            category=body.category,
            unit=body.unit,
            calories_per_unit=_optional(body.calories_per_unit, "calories"),
            protein_per_unit=_optional(body.protein_per_unit, "protein"),
            default_shelf_life_days=body.default_shelf_life_days,
            photo_id=body.photo_id,
        )


def _number(text: str, label: str) -> Decimal:
    try:
        value = Decimal(text)
    except InvalidOperation as exc:
        raise BadRequestError(f"{label} must be a number") from exc
    if not value.is_finite():
        raise BadRequestError(f"{label} must be a number")
    return value


def _positive(text: str, label: str) -> Decimal:
    value = _number(text, label)
    if value <= 0:
        raise BadRequestError(f"{label} must be positive")
    return value


def _optional(text: str | None, label: str) -> Decimal | None:
    if text is None or not text.strip():
        return None
    value = _number(text, label)
    if value < 0:
        raise BadRequestError(f"{label} cannot be negative")
    return value
