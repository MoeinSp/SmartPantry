import threading
from dataclasses import replace
from decimal import Decimal

from app.modules.shopping.contracts import Store, StorePrice
from app.modules.shopping.seed_data import STORE_PRICES, STORES


class MemoryStoreDirectory:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._stores: dict[int, Store] = {store.store_id: store for store in STORES}
        self._prices: dict[tuple[int, int], Decimal] = {
            (price.store_id, price.ingredient_id): price.unit_price for price in STORE_PRICES
        }
        self._next_id = max(self._stores, default=0) + 1

    def list_stores(self) -> list[Store]:
        with self._lock:
            return sorted(self._stores.values(), key=lambda store: (store.name, store.store_id))

    def get_store(self, store_id: int) -> Store | None:
        with self._lock:
            return self._stores.get(store_id)

    def prices_for(self, store_id: int) -> list[StorePrice] | None:
        with self._lock:
            if store_id not in self._stores:
                return None
            return [
                StorePrice(store, ingredient, price)
                for (store, ingredient), price in sorted(self._prices.items())
                if store == store_id
            ]

    # ---- admin panel ----------------------------------------------------------

    def add_store(self, name: str, chain_brand: str | None) -> Store:
        with self._lock:
            store = Store(self._next_id, name, chain_brand, None, None)
            self._stores[store.store_id] = store
            self._next_id += 1
            return store

    def update_store(self, store_id: int, name: str, chain_brand: str | None) -> Store | None:
        with self._lock:
            if store_id not in self._stores:
                return None
            store = replace(self._stores[store_id], name=name, chain_brand=chain_brand)
            self._stores[store_id] = store
            return store

    def delete_store(self, store_id: int) -> bool:
        with self._lock:
            if self._stores.pop(store_id, None) is None:
                return False
            for key in [key for key in self._prices if key[0] == store_id]:
                del self._prices[key]
            return True

    def set_price(self, store_id: int, ingredient_id: int, unit_price: Decimal) -> StorePrice:
        with self._lock:
            self._prices[(store_id, ingredient_id)] = unit_price
            return StorePrice(store_id, ingredient_id, unit_price)

    def delete_price(self, store_id: int, ingredient_id: int) -> bool:
        with self._lock:
            return self._prices.pop((store_id, ingredient_id), None) is not None
