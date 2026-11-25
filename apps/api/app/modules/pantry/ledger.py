from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Callable, Protocol, TypeVar

if TYPE_CHECKING:
    from app.modules.pantry.engine import PantryState

T = TypeVar("T")


@dataclass(frozen=True)
class StockRow:
    """On-hand total for one ingredient: the sum of its batches."""

    ingredient_id: int
    quantity: Decimal
    min_threshold: Decimal
    expires_on: date | None = None


@dataclass(frozen=True)
class Location:
    location_id: int
    user_id: int
    name: str
    kind: str


@dataclass(frozen=True)
class Batch:
    """One intake of an ingredient, kept apart so it can expire on its own date."""

    batch_id: int
    user_id: int
    ingredient_id: int
    location_id: int
    quantity: Decimal
    purchased_on: date | None
    expires_on: date | None


@dataclass(frozen=True)
class Intake:
    ingredient_id: int
    qty: Decimal
    location_id: int | None = None
    purchased_on: date | None = None
    expires_on: date | None = None


@dataclass(frozen=True)
class Movement:
    tx_id: int
    user_id: int
    ingredient_id: int
    recipe_id: int | None
    delta_qty: Decimal
    photo_id: int | None
    reason: str
    at: datetime | None = None
    batch_id: int | None = None
    note: str | None = None


class PantryLedger(Protocol):
    def list_stocks(self, user_id: int) -> list[StockRow]:
        """On-hand rows for one user."""

    def list_transactions(self, user_id: int) -> list[Movement]:
        """Ledger rows for one user, newest first."""

    def snapshot(self, user_id: int) -> "PantryState":
        """A copy of the user's pantry to read from. Changes to it are not saved."""

    def change(self, user_id: int, apply: Callable[["PantryState"], T]) -> T:
        """Run apply on the user's pantry and save the result atomically.

        If apply raises, nothing is saved. Concurrent changes for one user run
        one after another.
        """
