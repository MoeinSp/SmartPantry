from contextlib import AbstractContextManager
from decimal import Decimal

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

    # ---- admin panel ----------------------------------------------------------

    def add_store(self, name: str, chain_brand: str | None) -> Store:
        query = """
            INSERT INTO shopping.stores (name, chain_brand)
            VALUES (%(name)s, %(chain_brand)s)
            RETURNING store_id, name, chain_brand, latitude, longitude
        """
        with self._connect() as conn:
            row = conn.execute(query, {"name": name, "chain_brand": chain_brand}).fetchone()
        return _store(row)

    def update_store(self, store_id: int, name: str, chain_brand: str | None) -> Store | None:
        query = """
            UPDATE shopping.stores
            SET name = %(name)s, chain_brand = %(chain_brand)s
            WHERE store_id = %(store_id)s
            RETURNING store_id, name, chain_brand, latitude, longitude
        """
        with self._connect() as conn:
            row = conn.execute(query, {"store_id": store_id, "name": name, "chain_brand": chain_brand}).fetchone()
        return None if row is None else _store(row)

    def delete_store(self, store_id: int) -> bool:
        """Its prices go with it; past purchases keep their rows with no store."""
        with self._connect() as conn:
            row = conn.execute(
                "DELETE FROM shopping.stores WHERE store_id = %(store_id)s RETURNING store_id",
                {"store_id": store_id},
            ).fetchone()
        return row is not None

    def set_price(self, store_id: int, ingredient_id: int, unit_price: Decimal) -> StorePrice:
        query = """
            INSERT INTO shopping.store_prices (store_id, ingredient_id, unit_price)
            VALUES (%(store_id)s, %(ingredient_id)s, %(unit_price)s)
            ON CONFLICT (store_id, ingredient_id)
            DO UPDATE SET unit_price = EXCLUDED.unit_price, updated_at = CURRENT_TIMESTAMP
            RETURNING store_id, ingredient_id, unit_price
        """
        params = {"store_id": store_id, "ingredient_id": ingredient_id, "unit_price": unit_price}
        with self._connect() as conn:
            row = conn.execute(query, params).fetchone()
        return StorePrice(row["store_id"], row["ingredient_id"], row["unit_price"])

    def delete_price(self, store_id: int, ingredient_id: int) -> bool:
        query = """
            DELETE FROM shopping.store_prices
            WHERE store_id = %(store_id)s AND ingredient_id = %(ingredient_id)s
            RETURNING price_id
        """
        with self._connect() as conn:
            row = conn.execute(query, {"store_id": store_id, "ingredient_id": ingredient_id}).fetchone()
        return row is not None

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
