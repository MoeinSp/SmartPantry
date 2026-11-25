from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Literal

from pydantic import BaseModel

from app.modules.catalog.contracts import IngredientCatalog
from app.modules.media.contracts import PhotoStore
from app.modules.pantry.contracts import LowStockSink
from app.modules.pantry.ledger import PantryLedger, StockRow
from app.shared.errors import BadRequestError, ConflictError, NotFoundError
from app.shared.numbers import exact_number

RestockReason = Literal["RESTOCK_PHOTO", "RECEIPT", "MANUAL"]


class ItemIn(BaseModel):
    ingredient_id: int
    qty: str


class StockOut(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    quantity: str
    min_threshold: str
    expires_on: date | None = None


class MovementOut(BaseModel):
    tx_id: int
    ingredient_id: int
    name_fa: str
    unit: str
    delta_qty: str
    reason: str
    recipe_id: int | None
    photo_id: int | None


class PantryService:
    def __init__(
        self,
        ledger: PantryLedger,
        catalog: IngredientCatalog,
        photos: PhotoStore,
        low_stock: LowStockSink,
    ) -> None:
        self._ledger = ledger
        self._catalog = catalog
        self._photos = photos
        self._low_stock = low_stock

    def list_stocks(self, user_id: int) -> list[StockOut]:
        rows = self._ledger.list_stocks(user_id)
        ingredients = self._catalog.get_ingredients([row.ingredient_id for row in rows])
        named: list[StockOut] = []
        for row in rows:
            ingredient = ingredients.get(row.ingredient_id)
            if ingredient is None:
                raise NotFoundError("stock ingredient is missing from the catalog")
            named.append(
                StockOut(
                    ingredient_id=ingredient.ingredient_id,
                    name_fa=ingredient.name_fa,
                    unit=ingredient.unit,
                    quantity=exact_number(row.quantity) or "0",
                    min_threshold=exact_number(row.min_threshold) or "0",
                    expires_on=row.expires_on,
                )
            )
        named.sort(key=lambda item: item.name_fa)
        return named

    def list_transactions(self, user_id: int) -> list[MovementOut]:
        rows = self._ledger.list_transactions(user_id)
        ingredients = self._catalog.get_ingredients([row.ingredient_id for row in rows])
        named: list[MovementOut] = []
        for row in rows:
            ingredient = ingredients.get(row.ingredient_id)
            if ingredient is None:
                raise NotFoundError("ledger ingredient is missing from the catalog")
            named.append(
                MovementOut(
                    tx_id=row.tx_id,
                    ingredient_id=ingredient.ingredient_id,
                    name_fa=ingredient.name_fa,
                    unit=ingredient.unit,
                    delta_qty=exact_number(row.delta_qty) or "0",
                    reason=row.reason,
                    recipe_id=row.recipe_id,
                    photo_id=row.photo_id,
                )
            )
        return named

    def restock(
        self,
        user_id: int,
        photo_id: int | None,
        reason: str,
        items: list[ItemIn],
    ) -> list[StockOut]:
        if reason not in ("RESTOCK_PHOTO", "RECEIPT", "MANUAL"):
            raise BadRequestError("restock reason must add stock")
        parsed = self._items(items)
        self._require_photo(user_id, photo_id)
        self._ledger.apply_restock(user_id, photo_id, reason, parsed)
        return self.list_stocks(user_id)

    def cook(
        self,
        user_id: int,
        recipe_id: int | None,
        photo_id: int | None,
        items: list[ItemIn],
    ) -> list[StockOut]:
        parsed = self._items(items)
        self._require_photo(user_id, photo_id)
        current = {row.ingredient_id: row for row in self._ledger.list_stocks(user_id)}
        for ingredient_id, qty in parsed:
            row = current.get(ingredient_id)
            if row is None:
                raise NotFoundError(f"ingredient {ingredient_id} is not in the pantry")
            if row.quantity < qty:
                raise ConflictError(
                    f"insufficient stock for ingredient {ingredient_id} "
                    f"(have {row.quantity}, need {qty})"
                )
        self._ledger.apply_cook(user_id, recipe_id, photo_id, parsed)
        for ingredient_id, qty in parsed:
            row = current[ingredient_id]
            new_qty = row.quantity - qty
            if row.quantity > row.min_threshold and new_qty <= row.min_threshold:
                self._low_stock.ensure_open_line(user_id, ingredient_id, _open_qty(row.min_threshold))
        return self.list_stocks(user_id)

    def _require_photo(self, user_id: int, photo_id: int | None) -> None:
        if photo_id is None:
            return
        photo = self._photos.get(photo_id)
        if photo is None or photo.user_id != user_id:
            raise NotFoundError("photo not found")

    def _items(self, items: list[ItemIn]) -> list[tuple[int, Decimal]]:
        if not items:
            raise BadRequestError("items must not be empty")
        seen: set[int] = set()
        parsed: list[tuple[int, Decimal]] = []
        for item in items:
            if item.ingredient_id in seen:
                raise BadRequestError("duplicate ingredient in detected items")
            seen.add(item.ingredient_id)
            if self._catalog.get_ingredient(item.ingredient_id) is None:
                raise BadRequestError(f"unknown ingredient {item.ingredient_id}")
            parsed.append((item.ingredient_id, _qty(item.qty)))
        parsed.sort(key=lambda row: row[0])
        return parsed


def _qty(value: str) -> Decimal:
    try:
        qty = Decimal(value)
    except InvalidOperation as exc:
        raise BadRequestError("quantity must be positive") from exc
    if qty <= 0:
        raise BadRequestError("quantity must be positive")
    return qty


def _open_qty(threshold: Decimal) -> Decimal:
    if threshold > 0:
        return threshold * 2
    return Decimal("1")


def stock_index(rows: list[StockRow]) -> dict[int, Decimal]:
    return {row.ingredient_id: row.quantity for row in rows}
