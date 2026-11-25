from dataclasses import dataclass
from decimal import Decimal
from typing import Protocol


@dataclass(frozen=True)
class Store:
    store_id: int
    name: str
    chain_brand: str | None
    latitude: Decimal
    longitude: Decimal


@dataclass(frozen=True)
class StorePrice:
    store_id: int
    ingredient_id: int
    unit_price: Decimal


class StoreDirectory(Protocol):
    def list_stores(self) -> list[Store]:
        """Stores sorted by name."""

    def get_store(self, store_id: int) -> Store | None:
        """One store, or None when the id is unknown."""

    def prices_for(self, store_id: int) -> list[StorePrice] | None:
        """Prices for a known store. None when the store does not exist."""
