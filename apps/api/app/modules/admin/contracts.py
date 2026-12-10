"""What the admin panel needs from other modules. The composition root passes
each module's own repository; admin imports none of them."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Protocol


class AdminAccount(Protocol):
    user_id: int
    email: str | None
    display_name: str
    phone: str | None
    is_admin: bool
    created_at: datetime | None


class AccountAdmin(Protocol):
    def by_id(self, user_id: int) -> AdminAccount | None: ...

    def search(self, text: str, limit: int, offset: int, admins_only: bool = False) -> tuple[list[AdminAccount], int]: ...

    def set_admin(self, user_id: int, is_admin: bool) -> AdminAccount | None: ...

    def delete(self, user_id: int) -> bool: ...

    def signups(self) -> dict[str, int]: ...


class AdminStore(Protocol):
    store_id: int
    name: str
    chain_brand: str | None


class AdminPrice(Protocol):
    store_id: int
    ingredient_id: int
    unit_price: Decimal


class StoreAdmin(Protocol):
    def list_stores(self) -> list[AdminStore]: ...

    def get_store(self, store_id: int) -> AdminStore | None: ...

    def prices_for(self, store_id: int) -> list[AdminPrice] | None: ...

    def add_store(self, name: str, chain_brand: str | None) -> AdminStore: ...

    def update_store(self, store_id: int, name: str, chain_brand: str | None) -> AdminStore | None: ...

    def delete_store(self, store_id: int) -> bool: ...

    def set_price(self, store_id: int, ingredient_id: int, unit_price: Decimal) -> AdminPrice: ...

    def delete_price(self, store_id: int, ingredient_id: int) -> bool: ...


class AdminIngredient(Protocol):
    ingredient_id: int
    name_fa: str
    name_en: str | None
    category: str
    unit: str
    calories_per_unit: Decimal | None
    protein_per_unit: Decimal | None
    default_shelf_life_days: int | None
    owner_id: int | None
    photo_id: int | None


@dataclass(frozen=True)
class IngredientFields:
    """The shape the catalog's add_shared / update_shared take (IngredientDraft)."""

    name_fa: str
    name_en: str | None
    category: str
    unit: str
    calories_per_unit: Decimal | None
    protein_per_unit: Decimal | None
    default_shelf_life_days: int | None
    photo_id: int | None


class CatalogAdmin(Protocol):
    def list_ingredients(self, category: str | None = None, user_id: int | None = None) -> list[AdminIngredient]: ...

    def get_ingredient(self, ingredient_id: int) -> AdminIngredient | None: ...

    def add_shared(self, draft) -> AdminIngredient: ...

    def update_shared(self, ingredient_id: int, draft) -> AdminIngredient | None: ...


class UsageReport(Protocol):
    def usage(self) -> dict[str, int]:
        """Counts across the app: households, stock, purchases, cooks, active users."""

    def system(self) -> dict[str, object]:
        """Database size, migration, connections and recent SMS codes."""


class SettingsStore(Protocol):
    def read(self) -> dict[str, str]: ...

    def write(self, values: dict[str, str | None]) -> None: ...


@dataclass(frozen=True)
class AdminEnv:
    """What the deploy's environment says, for the panel's settings and system pages."""

    version: str = "dev"
    environment: str = "development"
    repository: str = "memory"
    sms_configured: bool = False
    sms_template_id: int | None = None
    llm_base_url: str | None = None
    llm_api_key: str | None = None
    llm_model: str = "gpt-4o-mini"


@dataclass(frozen=True)
class LlmConnection:
    base_url: str
    api_key: str
    model: str


# Sends one short message through an OpenAI-compatible endpoint; returns the reply or raises.
LlmProbe = Callable[[LlmConnection], str]
