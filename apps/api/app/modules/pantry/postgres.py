import json
from decimal import Decimal

import psycopg
from psycopg.rows import dict_row

from app.modules.pantry.ledger import Movement, StockRow


class PostgresPantryLedger:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def list_stocks(self, user_id: int) -> list[StockRow]:
        query = """
            SELECT ingredient_id, quantity, min_threshold, expiration_date
            FROM pantry.stocks
            WHERE user_id = %(user_id)s
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"user_id": user_id}).fetchall()
        return [
            StockRow(row["ingredient_id"], row["quantity"], row["min_threshold"], row["expiration_date"])
            for row in rows
        ]

    def list_transactions(self, user_id: int) -> list[Movement]:
        query = """
            SELECT tx_id, user_id, ingredient_id, recipe_id, delta_qty, photo_id, reason
            FROM pantry.inventory_transactions
            WHERE user_id = %(user_id)s
            ORDER BY tx_id DESC
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"user_id": user_id}).fetchall()
        return [
            Movement(
                row["tx_id"],
                row["user_id"],
                row["ingredient_id"],
                row["recipe_id"],
                row["delta_qty"],
                row["photo_id"],
                row["reason"],
            )
            for row in rows
        ]

    def apply_restock(
        self,
        user_id: int,
        photo_id: int | None,
        reason: str,
        items: list[tuple[int, Decimal]],
    ) -> None:
        payload = _payload(items)
        with self._connect() as conn:
            conn.execute(
                "CALL pantry.sp_restock(%s, %s, %s::pantry.transaction_reason, %s::jsonb)",
                (user_id, photo_id, reason, payload),
            )

    def apply_cook(
        self,
        user_id: int,
        recipe_id: int | None,
        photo_id: int | None,
        items: list[tuple[int, Decimal]],
    ) -> None:
        payload = _payload(items)
        with self._connect() as conn:
            conn.execute(
                "CALL pantry.sp_photo_cook_deplete(%s, %s, %s, %s::jsonb)",
                (user_id, recipe_id, photo_id, payload),
            )

    def _connect(self) -> psycopg.Connection:
        return psycopg.connect(self._database_url, row_factory=dict_row)


def _payload(items: list[tuple[int, Decimal]]) -> str:
    return json.dumps(
        [{"ingredient_id": ingredient_id, "qty": format(qty, "f")} for ingredient_id, qty in items]
    )
