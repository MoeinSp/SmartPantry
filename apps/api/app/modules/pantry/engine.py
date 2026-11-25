"""The pantry's rules, kept apart from storage.

A PantryState is one user's pantry: storage locations, stock batches, low-stock
thresholds and barcode links. Every operation validates its whole input before
it changes anything, so a rejected request leaves the state as it was. Each
change to a quantity writes one ledger movement, which keeps this invariant:

    sum(batch quantities) == stock total, and
    stock total after - stock total before == sum(movement deltas)

Stock leaves first-expiring-first-out (FEFO). Batches with no expiry date go last.
"""

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timezone
from decimal import Decimal

from app.modules.pantry.ledger import Batch, Intake, Location, Movement, StockRow
from app.shared.errors import BadRequestError, ConflictError, NotFoundError

LOCATION_KINDS = ("fridge", "freezer", "cabinet", "custom")
DEFAULT_LOCATIONS = (("یخچال", "fridge"), ("فریزر", "freezer"), ("کابینت", "cabinet"))
ADD_REASONS = frozenset({"RESTOCK_PHOTO", "RECEIPT", "MANUAL"})
TAKE_REASONS = frozenset({"PHOTO_COOK", "WASTE", "MANUAL"})
DISCARD_REASONS = frozenset({"WASTE", "MANUAL"})
DEFAULT_THRESHOLD = Decimal("1")
NOTE_LIMIT = 200
ZERO = Decimal("0")


def fefo_key(batch: Batch) -> tuple:
    return (
        batch.expires_on is None,
        batch.expires_on or date.max,
        batch.purchased_on or date.max,
        batch.batch_id,
    )


def _note(note: str | None) -> str | None:
    if note is None:
        return None
    cleaned = note.strip()
    if len(cleaned) > NOTE_LIMIT:
        raise BadRequestError(f"note must be at most {NOTE_LIMIT} characters")
    return cleaned or None


def _positive(qty: Decimal) -> Decimal:
    if qty <= 0:
        raise BadRequestError("quantity must be positive")
    return qty


@dataclass
class PantryState:
    user_id: int
    locations: dict[int, Location]
    batches: dict[int, Batch]
    thresholds: dict[int, Decimal]
    barcodes: dict[str, int]
    allocate: Callable[[str], int]
    # Movements written by this change, oldest first.
    movements: list[Movement] = field(default_factory=list)

    # ---- reads -----------------------------------------------------------

    def totals(self) -> dict[int, Decimal]:
        totals = {ingredient_id: ZERO for ingredient_id in self.thresholds}
        for batch in self.batches.values():
            totals[batch.ingredient_id] = totals.get(batch.ingredient_id, ZERO) + batch.quantity
        return totals

    def stock_rows(self) -> list[StockRow]:
        soonest: dict[int, date] = {}
        for batch in self.batches.values():
            if batch.expires_on is None:
                continue
            current = soonest.get(batch.ingredient_id)
            if current is None or batch.expires_on < current:
                soonest[batch.ingredient_id] = batch.expires_on
        return [
            StockRow(
                ingredient_id,
                quantity,
                self.thresholds.get(ingredient_id, DEFAULT_THRESHOLD),
                soonest.get(ingredient_id),
            )
            for ingredient_id, quantity in sorted(self.totals().items())
        ]

    def batches_of(self, ingredient_id: int) -> list[Batch]:
        return sorted(
            (batch for batch in self.batches.values() if batch.ingredient_id == ingredient_id),
            key=fefo_key,
        )

    def batch(self, batch_id: int) -> Batch:
        found = self.batches.get(batch_id)
        if found is None:
            raise NotFoundError("batch not found")
        return found

    def location(self, location_id: int) -> Location:
        found = self.locations.get(location_id)
        if found is None:
            raise NotFoundError("location not found")
        return found

    # ---- locations -------------------------------------------------------

    def ensure_defaults(self) -> None:
        if self.locations:
            return
        for name, kind in DEFAULT_LOCATIONS:
            location_id = self.allocate("location")
            self.locations[location_id] = Location(location_id, self.user_id, name, kind)

    def default_location_id(self) -> int:
        self.ensure_defaults()
        fridges = sorted(loc.location_id for loc in self.locations.values() if loc.kind == "fridge")
        return fridges[0] if fridges else min(self.locations)

    def _check_name(self, name: str, kind: str, skip: int | None = None) -> str:
        cleaned = name.strip()
        if not cleaned or len(cleaned) > 40:
            raise BadRequestError("location name must be 1 to 40 characters")
        if kind not in LOCATION_KINDS:
            raise BadRequestError("unknown location kind")
        taken = {
            loc.name.casefold() for loc in self.locations.values() if loc.location_id != skip
        }
        if cleaned.casefold() in taken:
            raise ConflictError("a location with this name already exists")
        return cleaned

    def add_location(self, name: str, kind: str) -> Location:
        self.ensure_defaults()
        cleaned = self._check_name(name, kind)
        location_id = self.allocate("location")
        location = Location(location_id, self.user_id, cleaned, kind)
        self.locations[location_id] = location
        return location

    def update_location(self, location_id: int, name: str | None, kind: str | None) -> Location:
        current = self.location(location_id)
        new_kind = kind if kind is not None else current.kind
        new_name = self._check_name(name if name is not None else current.name, new_kind, skip=location_id)
        updated = replace(current, name=new_name, kind=new_kind)
        self.locations[location_id] = updated
        return updated

    def remove_location(self, location_id: int, move_to: int | None) -> None:
        self.location(location_id)
        if len(self.locations) == 1:
            raise ConflictError("the last location cannot be removed")
        inside = [batch for batch in self.batches.values() if batch.location_id == location_id]
        if inside:
            if move_to is None:
                raise ConflictError("location is not empty; choose where its items go")
            if move_to == location_id:
                raise BadRequestError("items must move to a different location")
            self.location(move_to)
            for batch in inside:
                self.batches[batch.batch_id] = replace(batch, location_id=move_to)
        del self.locations[location_id]

    # ---- quantities ------------------------------------------------------

    def intake(
        self,
        items: list[Intake],
        reason: str,
        photo_id: int | None = None,
        note: str | None = None,
    ) -> list[Batch]:
        if reason not in ADD_REASONS:
            raise BadRequestError("restock reason must add stock")
        if not items:
            raise BadRequestError("items must not be empty")
        cleaned_note = _note(note)
        default_location = self.default_location_id()
        for item in items:
            _positive(item.qty)
            if item.location_id is not None:
                self.location(item.location_id)
            if item.purchased_on and item.expires_on and item.expires_on < item.purchased_on:
                raise BadRequestError("expiry date is before the purchase date")
        touched: list[Batch] = []
        for item in items:
            location_id = item.location_id if item.location_id is not None else default_location
            twin = next(
                (
                    batch
                    for batch in self.batches.values()
                    if batch.ingredient_id == item.ingredient_id
                    and batch.location_id == location_id
                    and batch.expires_on == item.expires_on
                    and batch.purchased_on == item.purchased_on
                ),
                None,
            )
            if twin is not None:
                batch = replace(twin, quantity=twin.quantity + item.qty)
            else:
                batch = Batch(
                    self.allocate("batch"),
                    self.user_id,
                    item.ingredient_id,
                    location_id,
                    item.qty,
                    item.purchased_on,
                    item.expires_on,
                )
            self.batches[batch.batch_id] = batch
            self.thresholds.setdefault(item.ingredient_id, DEFAULT_THRESHOLD)
            self._record(item.ingredient_id, item.qty, reason, photo_id=photo_id, batch_id=batch.batch_id, note=cleaned_note)
            touched.append(batch)
        return touched

    def take(
        self,
        items: list[tuple[int, Decimal]],
        reason: str,
        recipe_id: int | None = None,
        photo_id: int | None = None,
        note: str | None = None,
    ) -> None:
        """Remove stock first-expiring-first. All or nothing."""
        if reason not in TAKE_REASONS:
            raise BadRequestError("this reason cannot remove stock")
        if not items:
            raise BadRequestError("items must not be empty")
        cleaned_note = _note(note)
        totals = self.totals()
        for ingredient_id, qty in items:
            _positive(qty)
            if ingredient_id not in totals:
                raise NotFoundError(f"ingredient {ingredient_id} is not in the pantry")
            have = totals[ingredient_id]
            if have < qty:
                raise ConflictError(
                    f"insufficient stock for ingredient {ingredient_id} (have {have}, need {qty})"
                )
            totals[ingredient_id] = have - qty
        for ingredient_id, qty in items:
            remaining = qty
            for batch in self.batches_of(ingredient_id):
                if remaining == 0:
                    break
                used = min(batch.quantity, remaining)
                remaining -= used
                left = batch.quantity - used
                if left == 0:
                    del self.batches[batch.batch_id]
                else:
                    self.batches[batch.batch_id] = replace(batch, quantity=left)
                self._record(
                    ingredient_id,
                    -used,
                    reason,
                    recipe_id=recipe_id,
                    photo_id=photo_id,
                    batch_id=batch.batch_id,
                    note=cleaned_note,
                )

    def adjust(self, ingredient_id: int, quantity: Decimal, note: str | None) -> Decimal:
        """Set the on-hand total by hand. Returns the change that was written."""
        if quantity < 0:
            raise BadRequestError("quantity cannot be negative")
        current = self.totals().get(ingredient_id, ZERO)
        delta = quantity - current
        if delta > 0:
            self.intake([Intake(ingredient_id, delta)], "MANUAL", note=note)
        elif delta < 0:
            self.take([(ingredient_id, -delta)], "MANUAL", note=note)
        else:
            self.thresholds.setdefault(ingredient_id, DEFAULT_THRESHOLD)
        return delta

    def move(self, batch_id: int, location_id: int, qty: Decimal | None = None) -> Batch:
        """Move a batch, or part of it, to another location. Totals do not change."""
        batch = self.batch(batch_id)
        self.location(location_id)
        amount = batch.quantity if qty is None else _positive(qty)
        if amount > batch.quantity:
            raise BadRequestError("cannot move more than the batch holds")
        if location_id == batch.location_id:
            return batch
        twin = next(
            (
                other
                for other in self.batches.values()
                if other.batch_id != batch_id
                and other.ingredient_id == batch.ingredient_id
                and other.location_id == location_id
                and other.expires_on == batch.expires_on
                and other.purchased_on == batch.purchased_on
            ),
            None,
        )
        if amount == batch.quantity:
            del self.batches[batch_id]
        else:
            self.batches[batch_id] = replace(batch, quantity=batch.quantity - amount)
        if twin is not None:
            moved = replace(twin, quantity=twin.quantity + amount)
        elif amount == batch.quantity:
            moved = replace(batch, location_id=location_id)
        else:
            moved = replace(batch, batch_id=self.allocate("batch"), location_id=location_id, quantity=amount)
        self.batches[moved.batch_id] = moved
        return moved

    def redate(self, batch_id: int, changes: dict[str, date | None]) -> Batch:
        batch = self.batch(batch_id)
        allowed = {"purchased_on", "expires_on"}
        if not set(changes) <= allowed:
            raise BadRequestError("only purchase and expiry dates can be edited")
        updated = replace(batch, **changes)
        if updated.purchased_on and updated.expires_on and updated.expires_on < updated.purchased_on:
            raise BadRequestError("expiry date is before the purchase date")
        self.batches[batch_id] = updated
        return updated

    def discard(self, batch_id: int, reason: str, note: str | None) -> Decimal:
        """Throw a whole batch away (WASTE) or remove it as a correction (MANUAL)."""
        if reason not in DISCARD_REASONS:
            raise BadRequestError("discard reason must be WASTE or MANUAL")
        batch = self.batch(batch_id)
        cleaned_note = _note(note)
        del self.batches[batch_id]
        self._record(batch.ingredient_id, -batch.quantity, reason, batch_id=batch_id, note=cleaned_note)
        return batch.quantity

    def set_threshold(self, ingredient_id: int, value: Decimal) -> None:
        if value < 0:
            raise BadRequestError("threshold cannot be negative")
        self.thresholds[ingredient_id] = value

    def link_barcode(self, code: str, ingredient_id: int) -> None:
        self.barcodes[code] = ingredient_id

    # ---- ledger ----------------------------------------------------------

    def _record(
        self,
        ingredient_id: int,
        delta: Decimal,
        reason: str,
        recipe_id: int | None = None,
        photo_id: int | None = None,
        batch_id: int | None = None,
        note: str | None = None,
    ) -> None:
        self.movements.append(
            Movement(
                tx_id=self.allocate("tx"),
                user_id=self.user_id,
                ingredient_id=ingredient_id,
                recipe_id=recipe_id,
                delta_qty=delta,
                photo_id=photo_id,
                reason=reason,
                at=datetime.now(timezone.utc),
                batch_id=batch_id,
                note=note,
            )
        )
