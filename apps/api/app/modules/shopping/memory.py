from app.modules.shopping.contracts import Store, StorePrice
from app.modules.shopping.seed_data import STORE_PRICES, STORES

_BY_ID = {store.store_id: store for store in STORES}


class MemoryStoreDirectory:
    def list_stores(self) -> list[Store]:
        return sorted(STORES, key=lambda store: (store.name, store.store_id))

    def get_store(self, store_id: int) -> Store | None:
        return _BY_ID.get(store_id)

    def prices_for(self, store_id: int) -> list[StorePrice] | None:
        if store_id not in _BY_ID:
            return None
        return [price for price in STORE_PRICES if price.store_id == store_id]
