"""Request and response models for lists, purchases, price history and budget."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

ListKind = Literal["daily", "weekly", "party", "custom"]


class PlanOut(BaseModel):
    recipe_id: int
    title: str
    servings: int


class ListOut(BaseModel):
    list_id: int
    name: str
    kind: str
    is_default: bool
    shared: bool
    open_count: int
    checked_count: int
    plans: list[PlanOut] = []


class ItemOut(BaseModel):
    item_id: int
    list_id: int
    ingredient_id: int
    name_fa: str
    unit: str
    category: str
    qty_needed: str
    is_auto_generated: bool
    note: str | None
    checked: bool
    # The last price this user paid, else the cheapest store price.
    last_price: str | None
    # Today plus the ingredient's shelf life: what the pantry will get by default.
    suggested_expires_on: date | None


class ListDetailOut(BaseModel):
    list: ListOut
    items: list[ItemOut]
    estimated_total: str


class ListIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    kind: ListKind = "custom"


class ListPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    kind: ListKind | None = None


class ItemIn(BaseModel):
    ingredient_id: int
    qty: str = "1"
    note: str | None = Field(default=None, max_length=200)


class ItemPatch(BaseModel):
    qty: str | None = None
    note: str | None = Field(default=None, max_length=200)
    clear_note: bool = False
    checked: bool | None = None


class PlanIn(BaseModel):
    recipe_id: int
    servings: int = Field(ge=1, le=50)


class FillOut(BaseModel):
    added: int
    low_stock: int
    from_recipes: int
    detail: ListDetailOut


class PurchaseLineIn(BaseModel):
    ingredient_id: int
    qty: str
    item_id: int | None = None
    unit_price: str | None = None
    to_pantry: bool = True
    expires_on: date | None = None
    location_id: int | None = None


class PurchaseIn(BaseModel):
    list_id: int | None = None
    store_id: int | None = None
    purchased_on: date | None = None
    items: list[PurchaseLineIn] = Field(min_length=1, max_length=200)


class PurchaseItemOut(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    category: str
    qty: str
    unit_price: str | None
    line_total: str | None


class PurchaseOut(BaseModel):
    purchase_id: int
    purchased_on: date
    month: str
    list_id: int | None
    store_id: int | None
    store_name: str | None
    total: str
    items: list[PurchaseItemOut]


class PricePoint(BaseModel):
    purchased_on: date
    unit_price: str
    store_name: str | None


class StoreQuote(BaseModel):
    store_id: int
    store_name: str
    unit_price: str


class PriceHistoryOut(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    points: list[PricePoint]
    store_prices: list[StoreQuote]
    latest: str | None
    average: str | None
    # Latest paid price against the first one, in percent (one decimal).
    change_pct: str | None


class CategoryAmount(BaseModel):
    category: str
    amount: str


class BudgetOut(BaseModel):
    month: str
    monthly_amount: str | None
    spent: str
    remaining: str | None
    percent_used: int | None
    by_category: list[CategoryAmount]


class BudgetIn(BaseModel):
    # None clears the budget.
    monthly_amount: str | None


class SpendingMonth(BaseModel):
    month: str
    total: str
    by_category: list[CategoryAmount]


class ShareOut(BaseModel):
    token: str
    path: str
    text: str


class SharedItemOut(BaseModel):
    name_fa: str
    unit: str
    qty_needed: str
    note: str | None
    checked: bool


class SharedListOut(BaseModel):
    name: str
    items: list[SharedItemOut]
    text: str
