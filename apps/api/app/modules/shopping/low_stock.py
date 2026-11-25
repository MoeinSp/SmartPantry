from decimal import Decimal

from app.modules.shopping.lines import ShoppingList


class ShoppingLowStockSink:
    def __init__(self, lines: ShoppingList) -> None:
        self._lines = lines

    def ensure_open_line(self, user_id: int, ingredient_id: int, qty_needed: Decimal) -> None:
        self._lines.ensure_open_line(user_id, ingredient_id, qty_needed)
