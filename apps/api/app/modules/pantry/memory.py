from decimal import Decimal

from app.modules.pantry.ledger import Movement, StockRow
from app.modules.pantry.seed_data import DEMO_STOCKS
from app.shared.errors import ConflictError, NotFoundError


class MemoryPantryLedger:
    def __init__(self) -> None:
        self._stocks: dict[tuple[int, int], StockRow] = {
            (user_id, ingredient_id): StockRow(ingredient_id, quantity, threshold)
            for user_id, ingredient_id, quantity, threshold in DEMO_STOCKS
        }
        self._movements: list[Movement] = []
        self._next_tx = 1

    def list_stocks(self, user_id: int) -> list[StockRow]:
        return [row for (owner, _), row in self._stocks.items() if owner == user_id]

    def list_transactions(self, user_id: int) -> list[Movement]:
        return [row for row in reversed(self._movements) if row.user_id == user_id]

    def apply_restock(
        self,
        user_id: int,
        photo_id: int | None,
        reason: str,
        items: list[tuple[int, Decimal]],
    ) -> None:
        for ingredient_id, qty in items:
            key = (user_id, ingredient_id)
            current = self._stocks.get(key)
            quantity = qty if current is None else current.quantity + qty
            threshold = Decimal("1") if current is None else current.min_threshold
            expires_on = None if current is None else current.expires_on
            self._stocks[key] = StockRow(ingredient_id, quantity, threshold, expires_on)
            self._record(user_id, ingredient_id, None, qty, photo_id, reason)

    def apply_cook(
        self,
        user_id: int,
        recipe_id: int | None,
        photo_id: int | None,
        items: list[tuple[int, Decimal]],
    ) -> None:
        planned: list[tuple[int, Decimal, StockRow]] = []
        for ingredient_id, qty in items:
            current = self._stocks.get((user_id, ingredient_id))
            if current is None:
                raise NotFoundError(f"ingredient {ingredient_id} is not in the pantry")
            if current.quantity < qty:
                raise ConflictError(
                    f"insufficient stock for ingredient {ingredient_id} "
                    f"(have {current.quantity}, need {qty})"
                )
            planned.append((ingredient_id, qty, current))
        for ingredient_id, qty, current in planned:
            self._stocks[(user_id, ingredient_id)] = StockRow(
                ingredient_id,
                current.quantity - qty,
                current.min_threshold,
                current.expires_on,
            )
            self._record(user_id, ingredient_id, recipe_id, -qty, photo_id, "PHOTO_COOK")

    def _record(
        self,
        user_id: int,
        ingredient_id: int,
        recipe_id: int | None,
        delta_qty: Decimal,
        photo_id: int | None,
        reason: str,
    ) -> None:
        self._movements.append(
            Movement(self._next_tx, user_id, ingredient_id, recipe_id, delta_qty, photo_id, reason)
        )
        self._next_tx += 1
