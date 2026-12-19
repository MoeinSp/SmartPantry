from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Literal

from pydantic import BaseModel, Field

from app.modules.catalog.contracts import IngredientCatalog
from app.modules.media.contracts import PhotoStore
from app.modules.pantry.contracts import LowStockSink
from app.modules.pantry.engine import PantryState
from app.modules.pantry.ledger import Batch, Intake, Location, Movement, PantryLedger, StockRow
from app.shared.errors import BadRequestError, NotFoundError
from app.shared.numbers import exact_number

RestockReason = Literal["RESTOCK_PHOTO", "RECEIPT", "MANUAL"]
StockStatus = Literal["ok", "low", "expiring", "expired"]
EXPIRING_DAYS = 3


# ---- request bodies --------------------------------------------------------


class ItemIn(BaseModel):
    ingredient_id: int
    qty: str
    location_id: int | None = None
    purchased_on: date | None = None
    expires_on: date | None = None


class LocationIn(BaseModel):
    name: str
    kind: Literal["fridge", "freezer", "cabinet", "custom"] = "custom"


class LocationPatch(BaseModel):
    name: str | None = None
    kind: Literal["fridge", "freezer", "cabinet", "custom"] | None = None


class BatchPatch(BaseModel):
    location_id: int | None = None
    qty: str | None = None
    purchased_on: date | None = None
    expires_on: date | None = None
    clear_expiry: bool = False


class DiscardIn(BaseModel):
    reason: Literal["WASTE", "MANUAL"] = "WASTE"
    note: str | None = Field(default=None, max_length=200)


class AdjustIn(BaseModel):
    quantity: str
    min_threshold: str | None = None
    note: str | None = Field(default=None, max_length=200)


class BulkIn(BaseModel):
    action: Literal["discard", "move"]
    batch_ids: list[int] = Field(min_length=1, max_length=200)
    location_id: int | None = None
    reason: Literal["WASTE", "MANUAL"] = "WASTE"
    note: str | None = Field(default=None, max_length=200)


class BarcodeIn(BaseModel):
    code: str = Field(pattern=r"^[0-9A-Za-z-]{4,64}$")
    ingredient_id: int


# ---- responses -------------------------------------------------------------


class StockOut(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    category: str
    quantity: str
    min_threshold: str
    expires_on: date | None = None
    status: StockStatus = "ok"
    batch_count: int = 0
    location_ids: list[int] = []


class LocationOut(BaseModel):
    location_id: int
    name: str
    kind: str
    batch_count: int


class BatchOut(BaseModel):
    batch_id: int
    ingredient_id: int
    name_fa: str
    unit: str
    category: str
    location_id: int
    quantity: str
    purchased_on: date | None
    expires_on: date | None
    days_left: int | None


class MovementOut(BaseModel):
    tx_id: int
    ingredient_id: int
    name_fa: str
    unit: str
    delta_qty: str
    reason: str
    recipe_id: int | None
    photo_id: int | None
    at: datetime | None = None
    batch_id: int | None = None
    note: str | None = None


class WasteLine(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    quantity: str
    times: int


class WasteOut(BaseModel):
    days: int
    events: int
    lines: list[WasteLine]


class UsagePoint(BaseModel):
    day: date
    used: str
    added: str
    wasted: str


class BarcodeOut(BaseModel):
    code: str
    ingredient_id: int | None
    name_fa: str | None


def _today() -> date:
    return date.today()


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

    # ---- reads -----------------------------------------------------------

    def list_stocks(self, user_id: int) -> list[StockOut]:
        state = self._ledger.snapshot(user_id)
        return self._stocks(state)

    def _stocks(self, state: PantryState) -> list[StockOut]:
        rows = [row for row in state.stock_rows() if row.quantity > 0 or row.ingredient_id in state.thresholds]
        ingredients = self._catalog.get_ingredients([row.ingredient_id for row in rows])
        today = _today()
        named: list[StockOut] = []
        for row in rows:
            ingredient = ingredients.get(row.ingredient_id)
            if ingredient is None:
                raise NotFoundError("stock ingredient is missing from the catalog")
            batches = state.batches_of(row.ingredient_id)
            named.append(
                StockOut(
                    ingredient_id=ingredient.ingredient_id,
                    name_fa=ingredient.name_fa,
                    unit=ingredient.unit,
                    category=ingredient.category,
                    quantity=exact_number(row.quantity) or "0",
                    min_threshold=exact_number(row.min_threshold) or "0",
                    expires_on=row.expires_on,
                    status=_status(row, today),
                    batch_count=len(batches),
                    location_ids=sorted({batch.location_id for batch in batches}),
                )
            )
        named.sort(key=lambda item: item.name_fa)
        return named

    def list_locations(self, user_id: int) -> list[LocationOut]:
        state = self._ledger.snapshot(user_id)
        return [self._location(state, loc) for loc in sorted(state.locations.values(), key=lambda l: l.location_id)]

    def list_batches(self, user_id: int, ingredient_id: int | None = None) -> list[BatchOut]:
        state = self._ledger.snapshot(user_id)
        batches = list(state.batches.values())
        if ingredient_id is not None:
            batches = state.batches_of(ingredient_id)
        return self._batches(batches, sort=ingredient_id is None)

    def list_transactions(
        self,
        user_id: int,
        reason: str | None = None,
        ingredient_id: int | None = None,
        since: date | None = None,
    ) -> list[MovementOut]:
        rows = self._ledger.list_transactions(user_id)
        if reason is not None:
            rows = [row for row in rows if row.reason == reason]
        if ingredient_id is not None:
            rows = [row for row in rows if row.ingredient_id == ingredient_id]
        if since is not None:
            rows = [row for row in rows if row.at is None or row.at.date() >= since]
        return self._movements(rows)

    def waste(self, user_id: int, days: int) -> WasteOut:
        since = _today() - timedelta(days=days)
        rows = [
            row
            for row in self._ledger.list_transactions(user_id)
            if row.reason == "WASTE" and (row.at is None or row.at.date() >= since)
        ]
        totals: dict[int, tuple[Decimal, int]] = {}
        for row in rows:
            qty, times = totals.get(row.ingredient_id, (Decimal("0"), 0))
            totals[row.ingredient_id] = (qty - row.delta_qty, times + 1)
        ingredients = self._catalog.get_ingredients(list(totals))
        lines = [
            WasteLine(
                ingredient_id=ingredient_id,
                name_fa=ingredients[ingredient_id].name_fa,
                unit=ingredients[ingredient_id].unit,
                quantity=exact_number(qty) or "0",
                times=times,
            )
            for ingredient_id, (qty, times) in totals.items()
            if ingredient_id in ingredients
        ]
        lines.sort(key=lambda line: (-line.times, line.name_fa))
        return WasteOut(days=days, events=len(rows), lines=lines)

    def usage(self, user_id: int, days: int) -> list[UsagePoint]:
        """Daily totals of stock used, added and wasted (in each ingredient's own unit, summed)."""
        today = _today()
        start = today - timedelta(days=days - 1)
        buckets = {start + timedelta(days=n): [Decimal("0")] * 3 for n in range(days)}
        for row in self._ledger.list_transactions(user_id):
            if row.at is None:
                continue
            # Stored in UTC; bucket by the same local calendar as `today`.
            at = row.at.astimezone() if row.at.tzinfo is not None else row.at
            bucket = buckets.get(at.date())
            if bucket is None:
                continue
            if row.reason == "WASTE":
                bucket[2] += -row.delta_qty
            elif row.delta_qty < 0:
                bucket[0] += -row.delta_qty
            else:
                bucket[1] += row.delta_qty
        return [
            UsagePoint(day=day, used=exact_number(v[0]) or "0", added=exact_number(v[1]) or "0", wasted=exact_number(v[2]) or "0")
            for day, v in sorted(buckets.items())
        ]

    def lookup_barcode(self, user_id: int, code: str) -> BarcodeOut:
        state = self._ledger.snapshot(user_id)
        ingredient_id = state.barcodes.get(code)
        ingredient = self._catalog.get_ingredient(ingredient_id) if ingredient_id is not None else None
        return BarcodeOut(
            code=code,
            ingredient_id=ingredient.ingredient_id if ingredient else None,
            name_fa=ingredient.name_fa if ingredient else None,
        )

    # ---- stock in and out -------------------------------------------------

    def restock(
        self,
        user_id: int,
        photo_id: int | None,
        reason: str,
        items: list[ItemIn],
        note: str | None = None,
    ) -> list[StockOut]:
        if reason not in ("RESTOCK_PHOTO", "RECEIPT", "MANUAL"):
            raise BadRequestError("restock reason must add stock")
        self._check_items(items)
        self._require_photo(user_id, photo_id)
        intakes = [
            Intake(
                item.ingredient_id,
                _qty(item.qty),
                item.location_id,
                item.purchased_on,
                item.expires_on if item.expires_on is not None else self._default_expiry(item),
            )
            for item in sorted(items, key=lambda item: item.ingredient_id)
        ]

        def apply(state: PantryState) -> list[StockOut]:
            state.intake(intakes, reason, photo_id=photo_id, note=note)
            return self._stocks(state)

        return self._ledger.change(user_id, apply)

    def cook(
        self,
        user_id: int,
        recipe_id: int | None,
        photo_id: int | None,
        items: list[ItemIn],
    ) -> list[StockOut]:
        self._check_items(items)
        self._require_photo(user_id, photo_id)
        parsed = sorted(((item.ingredient_id, _qty(item.qty)) for item in items), key=lambda row: row[0])
        return self._take(user_id, lambda state: state.take(parsed, "PHOTO_COOK", recipe_id=recipe_id, photo_id=photo_id))

    def adjust(self, user_id: int, ingredient_id: int, body: AdjustIn) -> list[StockOut]:
        if self._catalog.get_ingredient(ingredient_id) is None:
            raise NotFoundError("ingredient not found")
        quantity = _amount(body.quantity)
        threshold = _amount(body.min_threshold) if body.min_threshold is not None else None

        def apply(state: PantryState) -> None:
            state.adjust(ingredient_id, quantity, body.note)
            if threshold is not None:
                state.set_threshold(ingredient_id, threshold)

        return self._take(user_id, apply)

    def discard(self, user_id: int, batch_id: int, body: DiscardIn) -> list[StockOut]:
        return self._take(user_id, lambda state: state.discard(batch_id, body.reason, body.note))

    def update_batch(self, user_id: int, batch_id: int, body: BatchPatch) -> BatchOut:
        qty = _qty(body.qty) if body.qty is not None else None
        changes: dict[str, date | None] = {}
        if body.purchased_on is not None:
            changes["purchased_on"] = body.purchased_on
        if body.clear_expiry:
            changes["expires_on"] = None
        elif body.expires_on is not None:
            changes["expires_on"] = body.expires_on

        def apply(state: PantryState) -> Batch:
            batch = state.batch(batch_id)
            if changes:
                batch = state.redate(batch_id, changes)
            if body.location_id is not None:
                batch = state.move(batch_id, body.location_id, qty)
            elif qty is not None:
                raise BadRequestError("a quantity is only used when moving; adjust the stock instead")
            return batch

        batch = self._ledger.change(user_id, apply)
        return self._batches([batch])[0]

    def bulk(self, user_id: int, body: BulkIn) -> list[StockOut]:
        if len(set(body.batch_ids)) != len(body.batch_ids):
            raise BadRequestError("duplicate batch in selection")
        if body.action == "move" and body.location_id is None:
            raise BadRequestError("choose a location to move to")

        def apply(state: PantryState) -> None:
            for batch_id in body.batch_ids:
                state.batch(batch_id)
            for batch_id in body.batch_ids:
                if body.action == "discard":
                    state.discard(batch_id, body.reason, body.note)
                else:
                    assert body.location_id is not None
                    state.move(batch_id, body.location_id)

        return self._take(user_id, apply)

    # ---- locations and barcodes ---------------------------------------------

    def add_location(self, user_id: int, body: LocationIn) -> LocationOut:
        def apply(state: PantryState) -> LocationOut:
            return self._location(state, state.add_location(body.name, body.kind))

        return self._ledger.change(user_id, apply)

    def update_location(self, user_id: int, location_id: int, body: LocationPatch) -> LocationOut:
        def apply(state: PantryState) -> LocationOut:
            return self._location(state, state.update_location(location_id, body.name, body.kind))

        return self._ledger.change(user_id, apply)

    def remove_location(self, user_id: int, location_id: int, move_to: int | None) -> None:
        self._ledger.change(user_id, lambda state: state.remove_location(location_id, move_to))

    def link_barcode(self, user_id: int, body: BarcodeIn) -> BarcodeOut:
        ingredient = self._catalog.get_ingredient(body.ingredient_id)
        if ingredient is None:
            raise BadRequestError(f"unknown ingredient {body.ingredient_id}")
        self._ledger.change(user_id, lambda state: state.link_barcode(body.code, body.ingredient_id))
        return BarcodeOut(code=body.code, ingredient_id=ingredient.ingredient_id, name_fa=ingredient.name_fa)

    # ---- helpers -----------------------------------------------------------

    def _take(self, user_id: int, act) -> list[StockOut]:
        """Run a change that may lower stock, then open shopping lines for what crossed its threshold."""
        crossed: list[tuple[int, Decimal]] = []

        def apply(state: PantryState) -> list[StockOut]:
            before = {row.ingredient_id: row for row in state.stock_rows()}
            act(state)
            for row in state.stock_rows():
                old = before.get(row.ingredient_id)
                if old is not None and old.quantity > old.min_threshold and row.quantity <= row.min_threshold:
                    crossed.append((row.ingredient_id, row.min_threshold))
            return self._stocks(state)

        result = self._ledger.change(user_id, apply)
        for ingredient_id, threshold in crossed:
            self._low_stock.ensure_open_line(user_id, ingredient_id, _open_qty(threshold))
        return result

    def _default_expiry(self, item: ItemIn) -> date | None:
        ingredient = self._catalog.get_ingredient(item.ingredient_id)
        if ingredient is None or not ingredient.default_shelf_life_days or item.purchased_on is None:
            return None
        return item.purchased_on + timedelta(days=ingredient.default_shelf_life_days)

    def _location(self, state: PantryState, location: Location) -> LocationOut:
        count = sum(1 for batch in state.batches.values() if batch.location_id == location.location_id)
        return LocationOut(location_id=location.location_id, name=location.name, kind=location.kind, batch_count=count)

    def _batches(self, batches: list[Batch], sort: bool = False) -> list[BatchOut]:
        ingredients = self._catalog.get_ingredients(sorted({batch.ingredient_id for batch in batches}))
        today = _today()
        out = []
        for batch in batches:
            ingredient = ingredients.get(batch.ingredient_id)
            if ingredient is None:
                raise NotFoundError("batch ingredient is missing from the catalog")
            out.append(
                BatchOut(
                    batch_id=batch.batch_id,
                    ingredient_id=batch.ingredient_id,
                    name_fa=ingredient.name_fa,
                    unit=ingredient.unit,
                    category=ingredient.category,
                    location_id=batch.location_id,
                    quantity=exact_number(batch.quantity) or "0",
                    purchased_on=batch.purchased_on,
                    expires_on=batch.expires_on,
                    days_left=(batch.expires_on - today).days if batch.expires_on else None,
                )
            )
        if sort:
            out.sort(key=lambda b: (b.expires_on is None, b.expires_on or date.max, b.name_fa, b.batch_id))
        return out

    def _movements(self, rows: list[Movement]) -> list[MovementOut]:
        ingredients = self._catalog.get_ingredients(sorted({row.ingredient_id for row in rows}))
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
                    at=row.at,
                    batch_id=row.batch_id,
                    note=row.note,
                )
            )
        return named

    def _require_photo(self, user_id: int, photo_id: int | None) -> None:
        if photo_id is None:
            return
        photo = self._photos.get(photo_id)
        if photo is None or photo.user_id != user_id:
            raise NotFoundError("photo not found")

    def _check_items(self, items: list[ItemIn]) -> None:
        if not items:
            raise BadRequestError("items must not be empty")
        seen: set[int] = set()
        for item in items:
            if item.ingredient_id in seen:
                raise BadRequestError("duplicate ingredient in detected items")
            seen.add(item.ingredient_id)
            if self._catalog.get_ingredient(item.ingredient_id) is None:
                raise BadRequestError(f"unknown ingredient {item.ingredient_id}")
            _qty(item.qty)


def _status(row: StockRow, today: date) -> StockStatus:
    if row.expires_on is not None and row.expires_on < today:
        return "expired"
    if row.expires_on is not None and (row.expires_on - today).days <= EXPIRING_DAYS:
        return "expiring"
    if row.quantity <= row.min_threshold:
        return "low"
    return "ok"


def _amount(value: str) -> Decimal:
    try:
        amount = Decimal(value)
    except InvalidOperation as exc:
        raise BadRequestError("quantity must be a number") from exc
    if not amount.is_finite() or amount < 0:
        raise BadRequestError("quantity cannot be negative")
    return amount


def _qty(value: str) -> Decimal:
    try:
        qty = Decimal(value)
    except InvalidOperation as exc:
        raise BadRequestError("quantity must be positive") from exc
    if not qty.is_finite() or qty <= 0:
        raise BadRequestError("quantity must be positive")
    return qty


def _open_qty(threshold: Decimal) -> Decimal:
    if threshold > 0:
        return threshold * 2
    return Decimal("1")


def stock_index(rows: list[StockRow]) -> dict[int, Decimal]:
    return {row.ingredient_id: row.quantity for row in rows}
