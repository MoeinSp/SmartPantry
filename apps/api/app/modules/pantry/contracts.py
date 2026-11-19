from decimal import Decimal
from typing import Protocol


class StockReader(Protocol):
    def quantities_for(self, user_id: int, ingredient_ids: list[int]) -> dict[int, Decimal]:
        """On-hand quantity for each id. Missing ingredients are zero."""


class LowStockSink(Protocol):
    def ensure_open_line(self, user_id: int, ingredient_id: int, qty_needed: Decimal) -> None:
        """Open one shopping line. Leave an existing open line unchanged."""
