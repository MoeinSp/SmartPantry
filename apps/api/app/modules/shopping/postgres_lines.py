from decimal import Decimal

import psycopg
from psycopg.rows import dict_row

from app.modules.shopping.lines import ShoppingLine
from app.shared.errors import NotFoundError


class PostgresShoppingList:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def list_open(self, user_id: int) -> list[ShoppingLine]:
        query = """
            SELECT user_id, ingredient_id, qty_needed, is_auto_generated, is_bought
            FROM shopping.items
            WHERE user_id = %(user_id)s AND is_bought = FALSE
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"user_id": user_id}).fetchall()
        return [
            ShoppingLine(
                row["user_id"],
                row["ingredient_id"],
                row["qty_needed"],
                row["is_auto_generated"],
                row["is_bought"],
            )
            for row in rows
        ]

    def ensure_open_line(self, user_id: int, ingredient_id: int, qty_needed: Decimal) -> None:
        query = """
            INSERT INTO shopping.items (user_id, ingredient_id, qty_needed, is_auto_generated)
            VALUES (%(user_id)s, %(ingredient_id)s, %(qty_needed)s, TRUE)
            ON CONFLICT (user_id, ingredient_id) WHERE is_bought = FALSE
            DO NOTHING
        """
        with self._connect() as conn:
            conn.execute(
                query,
                {"user_id": user_id, "ingredient_id": ingredient_id, "qty_needed": qty_needed},
            )

    def mark_bought(self, user_id: int, ingredient_id: int) -> None:
        query = """
            UPDATE shopping.items
            SET is_bought = TRUE
            WHERE user_id = %(user_id)s AND ingredient_id = %(ingredient_id)s AND is_bought = FALSE
        """
        with self._connect() as conn:
            result = conn.execute(query, {"user_id": user_id, "ingredient_id": ingredient_id})
            if result.rowcount == 0:
                raise NotFoundError("open shopping line not found")

    def _connect(self) -> psycopg.Connection:
        return psycopg.connect(self._database_url, row_factory=dict_row)
