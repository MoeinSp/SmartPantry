from decimal import Decimal

from app.modules.shopping.lines import ShoppingLine
from app.shared.errors import NotFoundError


class MemoryShoppingList:
    def __init__(self) -> None:
        self._lines: list[ShoppingLine] = []

    def list_open(self, user_id: int) -> list[ShoppingLine]:
        return [line for line in self._lines if line.user_id == user_id and not line.is_bought]

    def ensure_open_line(self, user_id: int, ingredient_id: int, qty_needed: Decimal) -> None:
        for line in self._lines:
            if line.user_id == user_id and line.ingredient_id == ingredient_id and not line.is_bought:
                return
        self._lines.append(
            ShoppingLine(
                user_id=user_id,
                ingredient_id=ingredient_id,
                qty_needed=qty_needed,
                is_auto_generated=True,
            )
        )

    def mark_bought(self, user_id: int, ingredient_id: int) -> None:
        for line in self._lines:
            if line.user_id == user_id and line.ingredient_id == ingredient_id and not line.is_bought:
                line.is_bought = True
                return
        raise NotFoundError("open shopping line not found")
