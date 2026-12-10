from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Protocol


@dataclass(frozen=True)
class Store:
    store_id: int
    name: str
    chain_brand: str | None
    latitude: Decimal | None
    longitude: Decimal | None


@dataclass(frozen=True)
class StorePrice:
    store_id: int
    ingredient_id: int
    unit_price: Decimal


@dataclass(frozen=True)
class PlannedRecipe:
    """What shopping needs to know about a recipe to plan it on a list."""

    recipe_id: int
    title: str
    servings: int
    owner_id: int | None
    # (ingredient_id, qty in the ingredient's base unit for `servings`, optional)
    lines: tuple[tuple[int, Decimal, bool], ...]


@dataclass(frozen=True)
class StockLevel:
    ingredient_id: int
    quantity: Decimal
    min_threshold: Decimal


@dataclass(frozen=True)
class Received:
    ingredient_id: int
    qty: Decimal
    purchased_on: date
    expires_on: date | None
    location_id: int | None = None


class RecipeSource(Protocol):
    """Read-only view of the recipe book, supplied by the composition root."""

    def planned_recipe(self, recipe_id: int) -> PlannedRecipe | None: ...


class PantryPort(Protocol):
    """Shopping reads stock levels and hands bought goods to the pantry through
    this port; it never imports the pantry module."""

    def levels(self, user_id: int) -> list[StockLevel]: ...

    def receive(self, user_id: int, items: list[Received]) -> None: ...


class StoreDirectory(Protocol):
    def list_stores(self) -> list[Store]:
        """Stores sorted by name."""

    def get_store(self, store_id: int) -> Store | None:
        """One store, or None when the id is unknown."""

    def prices_for(self, store_id: int) -> list[StorePrice] | None:
        """Prices for a known store. None when the store does not exist."""
