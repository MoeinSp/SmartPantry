from datetime import date
from dataclasses import dataclass
from decimal import Decimal
from typing import Protocol


@dataclass(frozen=True)
class StockRow:
    ingredient_id: int
    quantity: Decimal
    min_threshold: Decimal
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


class PantryLedger(Protocol):
    def list_stocks(self, user_id: int) -> list[StockRow]:
        """On-hand rows for one user."""

    def list_transactions(self, user_id: int) -> list[Movement]:
        """Ledger rows for one user, newest first."""

    def apply_restock(
        self,
        user_id: int,
        photo_id: int | None,
        reason: str,
        items: list[tuple[int, Decimal]],
    ) -> None:
        """Add stock and write a positive ledger row. Items are unique and positive."""

    def apply_cook(
        self,
        user_id: int,
        recipe_id: int | None,
        photo_id: int | None,
        items: list[tuple[int, Decimal]],
    ) -> None:
        """Subtract stock. Raise if a row is missing or too small. No partial apply."""
