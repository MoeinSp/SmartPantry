"""The shopping module's own data: lists, their lines, planned recipes,
purchases with the prices actually paid, and the monthly budget."""

from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Protocol

LIST_KINDS = ("daily", "weekly", "party", "custom")
DEFAULT_LIST_NAME = "خرید روزانه"
CENT = Decimal("0.01")


@dataclass
class ShoppingLine:
    user_id: int
    ingredient_id: int
    qty_needed: Decimal
    is_auto_generated: bool
    is_bought: bool = False
    item_id: int = 0
    list_id: int = 0
    note: str | None = None
    checked: bool = False


@dataclass(frozen=True)
class ListRow:
    list_id: int
    user_id: int
    name: str
    kind: str
    is_default: bool
    share_token: str | None = None


@dataclass(frozen=True)
class PlanRow:
    list_id: int
    recipe_id: int
    servings: int


@dataclass(frozen=True)
class PurchaseItem:
    ingredient_id: int
    qty: Decimal
    unit_price: Decimal | None

    @property
    def line_total(self) -> Decimal | None:
        if self.unit_price is None:
            return None
        return (self.qty * self.unit_price).quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class Purchase:
    purchase_id: int
    user_id: int
    list_id: int | None
    store_id: int | None
    purchased_on: date
    items: tuple[PurchaseItem, ...]

    @property
    def total(self) -> Decimal:
        return sum((item.line_total for item in self.items if item.line_total is not None), Decimal(0))


class ShoppingList(Protocol):
    # ---- the low-stock port and the flat list of every open line ----------

    def list_open(self, user_id: int) -> list[ShoppingLine]:
        """Open lines for one user, across all of their lists."""

    def ensure_open_line(self, user_id: int, ingredient_id: int, qty_needed: Decimal) -> None:
        """Open an automatic line on the default list, unless the ingredient is
        already open on any list of the user."""

    def mark_bought(self, user_id: int, ingredient_id: int) -> None:
        """Close one open line (the default list first). Raise when there is none."""

    # ---- lists --------------------------------------------------------------

    def lists(self, user_id: int) -> list[ListRow]:
        """Every list of the user, default first. Creates the default list."""

    def get_list(self, user_id: int, list_id: int) -> ListRow | None:
        """One list of this user, or None."""

    def add_list(self, user_id: int, name: str, kind: str) -> ListRow:
        """A new, non-default list."""

    def save_list(self, row: ListRow) -> None:
        """Store name, kind and share token."""

    def delete_list(self, user_id: int, list_id: int) -> None:
        """Remove a non-default list with its lines and plans. Purchases stay."""

    def list_by_token(self, token: str) -> ListRow | None:
        """The list shared under this token."""

    # ---- lines --------------------------------------------------------------

    def lines(self, user_id: int, list_id: int) -> list[ShoppingLine]:
        """Open lines of one list."""

    def get_line(self, user_id: int, item_id: int) -> ShoppingLine | None:
        """One open line of this user."""

    def add_line(
        self, user_id: int, list_id: int, ingredient_id: int, qty: Decimal, note: str | None, auto: bool
    ) -> ShoppingLine:
        """Add to the list. An open line for the same ingredient grows instead."""

    def save_line(self, line: ShoppingLine) -> None:
        """Store quantity, note and checked state of an open line."""

    def remove_line(self, user_id: int, item_id: int) -> ShoppingLine | None:
        """Delete an open line and return it, or None."""

    # ---- planned recipes ----------------------------------------------------

    def plans(self, list_id: int) -> list[PlanRow]:
        """Recipes planned on a list."""

    def set_plan(self, list_id: int, recipe_id: int, servings: int) -> None:
        """Plan a recipe, or change its servings."""

    def remove_plan(self, list_id: int, recipe_id: int) -> bool:
        """Unplan a recipe. False when it was not planned."""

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
        """Store one purchase and close the bought lines, in one transaction."""

    def purchases(self, user_id: int, since: date | None = None) -> list[Purchase]:
        """Purchases of the user, optionally from a date on."""

    def get_budget(self, user_id: int) -> Decimal | None:
        """Monthly budget, or None when unset."""

    def set_budget(self, user_id: int, amount: Decimal | None) -> None:
        """Set or clear the monthly budget."""
