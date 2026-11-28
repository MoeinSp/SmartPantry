from contextlib import AbstractContextManager

import psycopg

from app.modules.shopping.contracts import Store, StorePrice
from app.shared.db import connect


class PostgresStoreDirectory:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def list_stores(self) -> list[Store]:
        query = """
            SELECT store_id, name, chain_brand, latitude, longitude
            FROM shopping.stores
            ORDER BY name, store_id
        """
        with self._connect() as conn:
            rows = conn.execute(query).fetchall()
        return [_store(row) for row in rows]

    def get_store(self, store_id: int) -> Store | None:
        query = """
            SELECT store_id, name, chain_brand, latitude, longitude
            FROM shopping.stores
            WHERE store_id = %(store_id)s
        """
        with self._connect() as conn:
            row = conn.execute(query, {"store_id": store_id}).fetchone()
        return None if row is None else _store(row)

    def prices_for(self, store_id: int) -> list[StorePrice] | None:
        if self.get_store(store_id) is None:
            return None
        query = """
            SELECT store_id, ingredient_id, unit_price
            FROM shopping.store_prices
            WHERE store_id = %(store_id)s
            ORDER BY ingredient_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"store_id": store_id}).fetchall()
        return [
            StorePrice(row["store_id"], row["ingredient_id"], row["unit_price"])
            for row in rows
        ]

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


def _store(row: dict) -> Store:
    return Store(
        store_id=row["store_id"],
        name=row["name"],
        chain_brand=row["chain_brand"],
        latitude=row["latitude"],
        longitude=row["longitude"],
    )
