from dataclasses import replace
from datetime import date
from decimal import Decimal
from itertools import count

from app.modules.shopping.lines import DEFAULT_LIST_NAME, ListRow, PlanRow, Purchase, PurchaseItem, ShoppingLine
from app.shared.errors import NotFoundError


class MemoryShoppingList:
    """Lists, lines, plans, purchases and budgets in process memory.

    Reads return copies, so a caller has to save a change explicitly, as with Postgres.
    """

    def __init__(self) -> None:
        self._lines: list[ShoppingLine] = []
        self._lists: dict[int, ListRow] = {}
        self._plans: dict[tuple[int, int], PlanRow] = {}
        self._purchases: list[Purchase] = []
        self._budgets: dict[int, Decimal] = {}
        self._list_ids = count(1)
        self._item_ids = count(1)
        self._purchase_ids = count(1)

    # ---- the low-stock port and the flat list -----------------------------

    def list_open(self, user_id: int) -> list[ShoppingLine]:
        return [replace(line) for line in self._lines if line.user_id == user_id and not line.is_bought]

    def ensure_open_line(self, user_id: int, ingredient_id: int, qty_needed: Decimal) -> None:
        for line in self._lines:
            if line.user_id == user_id and line.ingredient_id == ingredient_id and not line.is_bought:
                return
        default = self._default(user_id)
        self._lines.append(
            ShoppingLine(
                user_id=user_id,
                ingredient_id=ingredient_id,
                qty_needed=qty_needed,
                is_auto_generated=True,
                item_id=next(self._item_ids),
                list_id=default.list_id,
            )
        )

    def mark_bought(self, user_id: int, ingredient_id: int) -> None:
        default = self._default(user_id).list_id
        open_lines = [
            line
            for line in self._lines
            if line.user_id == user_id and line.ingredient_id == ingredient_id and not line.is_bought
        ]
        if not open_lines:
            raise NotFoundError("open shopping line not found")
        open_lines.sort(key=lambda line: (line.list_id != default, line.item_id))
        open_lines[0].is_bought = True

    # ---- lists --------------------------------------------------------------

    def lists(self, user_id: int) -> list[ListRow]:
        self._default(user_id)
        rows = [row for row in self._lists.values() if row.user_id == user_id]
        return sorted(rows, key=lambda row: (not row.is_default, row.list_id))

    def get_list(self, user_id: int, list_id: int) -> ListRow | None:
        row = self._lists.get(list_id)
        return row if row is not None and row.user_id == user_id else None

    def add_list(self, user_id: int, name: str, kind: str) -> ListRow:
        self._default(user_id)
        row = ListRow(next(self._list_ids), user_id, name, kind, False)
        self._lists[row.list_id] = row
        return row

    def save_list(self, row: ListRow) -> None:
        if row.list_id in self._lists:
            self._lists[row.list_id] = row

    def delete_list(self, user_id: int, list_id: int) -> None:
        row = self.get_list(user_id, list_id)
        if row is None or row.is_default:
            return
        del self._lists[list_id]
        self._lines = [line for line in self._lines if line.list_id != list_id]
        self._plans = {key: plan for key, plan in self._plans.items() if key[0] != list_id}
        self._purchases = [
            replace(purchase, list_id=None) if purchase.list_id == list_id else purchase
            for purchase in self._purchases
        ]

    def list_by_token(self, token: str) -> ListRow | None:
        return next((row for row in self._lists.values() if row.share_token == token), None)

    # ---- lines --------------------------------------------------------------

    def lines(self, user_id: int, list_id: int) -> list[ShoppingLine]:
        return [
            replace(line)
            for line in self._lines
            if line.user_id == user_id and line.list_id == list_id and not line.is_bought
        ]

    def get_line(self, user_id: int, item_id: int) -> ShoppingLine | None:
        line = self._open(user_id, item_id)
        return None if line is None else replace(line)

    def add_line(
        self, user_id: int, list_id: int, ingredient_id: int, qty: Decimal, note: str | None, auto: bool
    ) -> ShoppingLine:
        for line in self._lines:
            if line.list_id == list_id and line.ingredient_id == ingredient_id and not line.is_bought:
                line.qty_needed += qty
                if note is not None:
                    line.note = note
                line.is_auto_generated = line.is_auto_generated and auto
                return replace(line)
        line = ShoppingLine(
            user_id=user_id,
            ingredient_id=ingredient_id,
            qty_needed=qty,
            is_auto_generated=auto,
            item_id=next(self._item_ids),
            list_id=list_id,
            note=note,
        )
        self._lines.append(line)
        return replace(line)

    def save_line(self, line: ShoppingLine) -> None:
        stored = self._open(line.user_id, line.item_id)
        if stored is None:
            raise NotFoundError("shopping line not found")
        stored.qty_needed = line.qty_needed
        stored.note = line.note
        stored.checked = line.checked

    def remove_line(self, user_id: int, item_id: int) -> ShoppingLine | None:
        stored = self._open(user_id, item_id)
        if stored is None:
            return None
        self._lines.remove(stored)
        return stored

    # ---- planned recipes ----------------------------------------------------

    def plans(self, list_id: int) -> list[PlanRow]:
        return sorted((plan for key, plan in self._plans.items() if key[0] == list_id), key=lambda plan: plan.recipe_id)

    def set_plan(self, list_id: int, recipe_id: int, servings: int) -> None:
        self._plans[(list_id, recipe_id)] = PlanRow(list_id, recipe_id, servings)

    def remove_plan(self, list_id: int, recipe_id: int) -> bool:
        return self._plans.pop((list_id, recipe_id), None) is not None

    # ---- purchases and budget -----------------------------------------------

    def record_purchase(
        self,
        user_id: int,
        list_id: int | None,
        store_id: int | None,
        purchased_on: date,
        items: list[PurchaseItem],
        close_item_ids: list[int],
    ) -> Purchase:
        purchase = Purchase(next(self._purchase_ids), user_id, list_id, store_id, purchased_on, tuple(items))
        closing = set(close_item_ids)
        for line in self._lines:
            if line.user_id == user_id and line.item_id in closing and not line.is_bought:
                line.is_bought = True
        self._purchases.append(purchase)
        return purchase

    def purchases(self, user_id: int, since: date | None = None) -> list[Purchase]:
        return [
            purchase
            for purchase in self._purchases
            if purchase.user_id == user_id and (since is None or purchase.purchased_on >= since)
        ]

    def get_budget(self, user_id: int) -> Decimal | None:
        return self._budgets.get(user_id)

    def set_budget(self, user_id: int, amount: Decimal | None) -> None:
        if amount is None:
            self._budgets.pop(user_id, None)
        else:
            self._budgets[user_id] = amount

    # ---- helpers --------------------------------------------------------------

    def _default(self, user_id: int) -> ListRow:
        for row in self._lists.values():
            if row.user_id == user_id and row.is_default:
                return row
        row = ListRow(next(self._list_ids), user_id, DEFAULT_LIST_NAME, "daily", True)
        self._lists[row.list_id] = row
        return row

    def _open(self, user_id: int, item_id: int) -> ShoppingLine | None:
        return next(
            (
                line
                for line in self._lines
                if line.item_id == item_id and line.user_id == user_id and not line.is_bought
            ),
            None,
        )
