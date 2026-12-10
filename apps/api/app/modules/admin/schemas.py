from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

# Same values as the catalog's CATEGORIES and UNITS (a test keeps them equal).
Category = Literal["produce", "dairy", "meat", "seafood", "grain", "spice", "pantry", "beverage", "other"]
Unit = Literal["g", "kg", "ml", "l", "pcs"]


class AdminOverviewOut(BaseModel):
    users_total: int
    users_today: int
    users_week: int
    users_month: int
    users_with_phone: int
    active_week: int
    households: int
    stock_batches: int
    purchases_month: int
    cooks_month: int
    custom_recipes: int
    custom_ingredients: int
    shared_ingredients: int
    stores: int
    prices: int


class AdminStoreIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    chain_brand: str | None = Field(default=None, max_length=120)


class AdminStoreOut(BaseModel):
    store_id: int
    name: str
    chain_brand: str | None
    price_count: int


class AdminPriceRowOut(BaseModel):
    """One shared ingredient and this store's price for it, if any."""

    ingredient_id: int
    name_fa: str
    name_en: str | None
    category: str
    unit: str
    unit_price: str | None


class AdminPriceIn(BaseModel):
    unit_price: Decimal = Field(ge=0, max_digits=12, decimal_places=2)


class AdminPriceLineIn(BaseModel):
    ingredient_id: int
    unit_price: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)


class AdminPricesIn(BaseModel):
    """Several prices at once. A null price removes that ingredient's price."""

    prices: list[AdminPriceLineIn] = Field(max_length=2000)


class AdminPricesOut(BaseModel):
    saved: int
    removed: int


class AdminIngredientIn(BaseModel):
    name_fa: str = Field(min_length=1, max_length=120)
    name_en: str | None = Field(default=None, max_length=120)
    category: Category
    unit: Unit
    calories_per_unit: Decimal | None = Field(default=None, ge=0, max_digits=8, decimal_places=3)
    protein_per_unit: Decimal | None = Field(default=None, ge=0, max_digits=8, decimal_places=3)
    default_shelf_life_days: int | None = Field(default=None, ge=0, le=3650)


class AdminIngredientOut(BaseModel):
    ingredient_id: int
    name_fa: str
    name_en: str | None
    category: str
    unit: str
    calories_per_unit: str | None
    protein_per_unit: str | None
    default_shelf_life_days: int | None
    photo_id: int | None


class AdminUserOut(BaseModel):
    user_id: int
    email: str | None
    phone: str | None
    display_name: str
    is_admin: bool
    created_at: str | None


class AdminUsersOut(BaseModel):
    items: list[AdminUserOut]
    total: int


class AdminUserPatchIn(BaseModel):
    is_admin: bool


class AdminAssistantOut(BaseModel):
    """The assistant's connection. The key is never returned, only its last characters."""

    mode: Literal["rules", "llm"]
    source: Literal["panel", "env", "none"]
    base_url: str | None
    model: str | None
    key_set: bool
    key_hint: str | None


class AdminAssistantIn(BaseModel):
    mode: Literal["rules", "llm", "env"]
    base_url: str | None = Field(default=None, max_length=300)
    model: str | None = Field(default=None, max_length=120)
    # None keeps the saved key; an empty string removes it.
    api_key: str | None = Field(default=None, max_length=500)


class AdminAssistantTestOut(BaseModel):
    ok: bool
    message: str
    reply: str | None = None
    elapsed_ms: int


class AdminSystemOut(BaseModel):
    version: str
    environment: str
    repository: str
    database: str
    postgres: str | None
    migration: str | None
    db_bytes: int
    connections: int
    uptime_sec: int
    server_time: datetime
    sms_configured: bool
    sms_template_id: int | None
    sms_day: int
    phone_users: int
    assistant_mode: Literal["rules", "llm"]
