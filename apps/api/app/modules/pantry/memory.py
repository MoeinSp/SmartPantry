"""In-memory pantry storage for tests and the demo. Same rules as Postgres via PantryState."""

import copy
import threading
from collections.abc import Callable
from decimal import Decimal
from typing import TypeVar

from app.modules.pantry.engine import DEFAULT_LOCATIONS, PantryState
from app.modules.pantry.ledger import Batch, Location, Movement, StockRow
from app.modules.pantry.seed_data import DEMO_STOCKS

T = TypeVar("T")


class MemoryPantryLedger:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._counters = {"location": 0, "batch": 0, "tx": 0}
        self._locations: dict[int, dict[int, Location]] = {}
        self._batches: dict[int, dict[int, Batch]] = {}
        self._thresholds: dict[int, dict[int, Decimal]] = {}
        self._barcodes: dict[int, dict[str, int]] = {}
        self._movements: list[Movement] = []
        for user_id, ingredient_id, quantity, threshold in DEMO_STOCKS:
            locations = self._ensure_locations(user_id)
            fridge = min(loc.location_id for loc in locations.values() if loc.kind == "fridge")
            batch_id = self._allocate("batch")
            self._batches.setdefault(user_id, {})[batch_id] = Batch(
                batch_id, user_id, ingredient_id, fridge, quantity, None, None
            )
            self._thresholds.setdefault(user_id, {})[ingredient_id] = threshold

    def _allocate(self, kind: str) -> int:
        self._counters[kind] += 1
        return self._counters[kind]

    def _ensure_locations(self, user_id: int) -> dict[int, Location]:
        locations = self._locations.setdefault(user_id, {})
        if not locations:
            for name, kind in DEFAULT_LOCATIONS:
                location_id = self._allocate("location")
                locations[location_id] = Location(location_id, user_id, name, kind)
        return locations

    def _state(self, user_id: int, allocate: Callable[[str], int]) -> PantryState:
        return PantryState(
            user_id=user_id,
            locations=dict(self._locations.get(user_id, {})),
            batches=dict(self._batches.get(user_id, {})),
            thresholds=dict(self._thresholds.get(user_id, {})),
            barcodes=dict(self._barcodes.get(user_id, {})),
            allocate=allocate,
        )

    # ---- reads -----------------------------------------------------------

    def snapshot(self, user_id: int) -> PantryState:
        with self._lock:
            self._ensure_locations(user_id)

            def refuse(kind: str) -> int:
                raise RuntimeError("a snapshot is read-only")

            return self._state(user_id, refuse)

    def list_stocks(self, user_id: int) -> list[StockRow]:
        return self.snapshot(user_id).stock_rows()

    def list_transactions(self, user_id: int) -> list[Movement]:
        with self._lock:
            return [row for row in reversed(self._movements) if row.user_id == user_id]

    # ---- writes ----------------------------------------------------------

    def change(self, user_id: int, apply: Callable[[PantryState], T]) -> T:
        with self._lock:
            self._ensure_locations(user_id)
            counters = copy.copy(self._counters)

            def allocate(kind: str) -> int:
                counters[kind] += 1
                return counters[kind]

            state = self._state(user_id, allocate)
            result = apply(state)
            # apply succeeded: commit everything at once.
            self._counters = counters
            self._locations[user_id] = state.locations
            self._batches[user_id] = state.batches
            self._thresholds[user_id] = state.thresholds
            self._barcodes[user_id] = state.barcodes
            self._movements.extend(state.movements)
            return result
