from dataclasses import dataclass
from decimal import Decimal
from typing import Protocol


@dataclass
class ShoppingLine:
    user_id: int
    ingredient_id: int
    qty_needed: Decimal
    is_auto_generated: bool
    is_bought: bool = False


class ShoppingList(Protocol):
    def list_open(self, user_id: int) -> list[ShoppingLine]:
        """Open lines for one user."""

    def ensure_open_line(self, user_id: int, ingredient_id: int, qty_needed: Decimal) -> None:
        """Create one open line. Leave an existing open line unchanged."""

    def mark_bought(self, user_id: int, ingredient_id: int) -> None:
        """Close the open line. Raise when there is no open line."""
