"""Postgres pantry storage.

change() takes a per-user advisory lock, loads the user's pantry, runs the
engine on it, and writes back only what changed, all in one transaction.
pantry.stocks keeps each ingredient's total (the sum of its batches) so the
recipe coverage view and the low-stock trigger keep working unchanged.
"""

from contextlib import AbstractContextManager
from collections.abc import Callable
from typing import TypeVar

import psycopg

from app.modules.pantry.engine import PantryState
from app.modules.pantry.ledger import Batch, Location, Movement, StockRow
from app.shared.db import connect

T = TypeVar("T")

_SEQUENCES = {
    "location": ("pantry.locations", "location_id"),
    "batch": ("pantry.batches", "batch_id"),
    "tx": ("pantry.inventory_transactions", "tx_id"),
}
# Two-key advisory lock: the first key namespaces pantry locks.
_LOCK_SPACE = 7301


class PostgresPantryLedger:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    # ---- reads -----------------------------------------------------------

    def list_stocks(self, user_id: int) -> list[StockRow]:
        query = """
            SELECT ingredient_id, quantity, min_threshold, expiration_date
            FROM pantry.stocks
            WHERE user_id = %(user_id)s
            ORDER BY ingredient_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"user_id": user_id}).fetchall()
        return [
            StockRow(row["ingredient_id"], row["quantity"], row["min_threshold"], row["expiration_date"])
            for row in rows
        ]

    def list_transactions(self, user_id: int) -> list[Movement]:
        query = """
            SELECT tx_id, user_id, ingredient_id, recipe_id, delta_qty, photo_id,
                   reason::text AS reason, created_at, batch_id, note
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
                row["created_at"],
                row["batch_id"],
                row["note"],
            )
            for row in rows
        ]

    def snapshot(self, user_id: int) -> PantryState:
        with self._connect() as conn:
            state = _load(conn, user_id, _refuse)
        if not state.locations:
            # First visit: create the default locations, then read again.
            self.change(user_id, lambda s: s.ensure_defaults())
            with self._connect() as conn:
                state = _load(conn, user_id, _refuse)
        return state

    # ---- writes ----------------------------------------------------------

    def change(self, user_id: int, apply: Callable[[PantryState], T]) -> T:
        with self._connect() as conn:
            with conn.transaction():
                conn.execute("SELECT pg_advisory_xact_lock(%s, %s)", (_LOCK_SPACE, user_id))

                def allocate(kind: str) -> int:
                    table, column = _SEQUENCES[kind]
                    row = conn.execute(
                        "SELECT nextval(pg_get_serial_sequence(%s, %s)) AS id", (table, column)
                    ).fetchone()
                    return int(row["id"])

                before = _load(conn, user_id, allocate)
                state = _load(conn, user_id, allocate)
                result = apply(state)
                _save(conn, user_id, before, state)
                return result

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


def _refuse(kind: str) -> int:
    raise RuntimeError("a snapshot is read-only")


def _load(conn: psycopg.Connection, user_id: int, allocate: Callable[[str], int]) -> PantryState:
    params = {"user_id": user_id}
    locations = {
        row["location_id"]: Location(row["location_id"], user_id, row["name"], row["kind"])
        for row in conn.execute(
            "SELECT location_id, name, kind FROM pantry.locations WHERE user_id = %(user_id)s", params
        ).fetchall()
    }
    batches = {
        row["batch_id"]: Batch(
            row["batch_id"],
            user_id,
            row["ingredient_id"],
            row["location_id"],
            row["quantity"],
            row["purchased_on"],
            row["expires_on"],
        )
        for row in conn.execute(
            """
            SELECT batch_id, ingredient_id, location_id, quantity, purchased_on, expires_on
            FROM pantry.batches WHERE user_id = %(user_id)s
            """,
            params,
        ).fetchall()
    }
    thresholds = {
        row["ingredient_id"]: row["min_threshold"]
        for row in conn.execute(
            "SELECT ingredient_id, min_threshold FROM pantry.stocks WHERE user_id = %(user_id)s", params
        ).fetchall()
    }
    barcodes = {
        row["code"]: row["ingredient_id"]
        for row in conn.execute(
            "SELECT code, ingredient_id FROM pantry.barcodes WHERE user_id = %(user_id)s", params
        ).fetchall()
    }
    return PantryState(user_id, locations, batches, thresholds, barcodes, allocate)


def _save(conn: psycopg.Connection, user_id: int, before: PantryState, after: PantryState) -> None:
    # 1. Locations that exist afterwards (batches may move into new ones).
    for location in after.locations.values():
        if before.locations.get(location.location_id) != location:
            conn.execute(
                """
                INSERT INTO pantry.locations (location_id, user_id, name, kind)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (location_id) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind
                """,
                (location.location_id, user_id, location.name, location.kind),
            )
    # 2. Batches: drop the gone, write the changed.
    gone = [batch_id for batch_id in before.batches if batch_id not in after.batches]
    if gone:
        conn.execute("DELETE FROM pantry.batches WHERE batch_id = ANY(%s)", (gone,))
    for batch in after.batches.values():
        if before.batches.get(batch.batch_id) != batch:
            conn.execute(
                """
                INSERT INTO pantry.batches
                    (batch_id, user_id, ingredient_id, location_id, quantity, purchased_on, expires_on)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (batch_id) DO UPDATE SET
                    location_id = EXCLUDED.location_id,
                    quantity = EXCLUDED.quantity,
                    purchased_on = EXCLUDED.purchased_on,
                    expires_on = EXCLUDED.expires_on
                """,
                (
                    batch.batch_id,
                    user_id,
                    batch.ingredient_id,
                    batch.location_id,
                    batch.quantity,
                    batch.purchased_on,
                    batch.expires_on,
                ),
            )
    # 3. Locations removed now that nothing points at them.
    removed = [location_id for location_id in before.locations if location_id not in after.locations]
    if removed:
        conn.execute("DELETE FROM pantry.locations WHERE location_id = ANY(%s)", (removed,))
    # 4. Stock totals and thresholds (this fires the low-stock trigger).
    old_rows = {row.ingredient_id: row for row in before.stock_rows()}
    for row in after.stock_rows():
        if old_rows.get(row.ingredient_id) != row:
            conn.execute(
                """
                INSERT INTO pantry.stocks (user_id, ingredient_id, quantity, min_threshold, expiration_date)
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (user_id, ingredient_id) DO UPDATE SET
                    quantity = EXCLUDED.quantity,
                    min_threshold = EXCLUDED.min_threshold,
                    expiration_date = EXCLUDED.expiration_date
                """,
                (user_id, row.ingredient_id, row.quantity, row.min_threshold, row.expires_on),
            )
    # 5. Barcode links.
    for code, ingredient_id in after.barcodes.items():
        if before.barcodes.get(code) != ingredient_id:
            conn.execute(
                """
                INSERT INTO pantry.barcodes (user_id, code, ingredient_id) VALUES (%s, %s, %s)
                ON CONFLICT (user_id, code) DO UPDATE SET ingredient_id = EXCLUDED.ingredient_id
                """,
                (user_id, code, ingredient_id),
            )
    # 6. The ledger.
    for movement in after.movements:
        conn.execute(
            """
            INSERT INTO pantry.inventory_transactions
                (tx_id, user_id, ingredient_id, recipe_id, delta_qty, photo_id, reason, created_at, batch_id, note)
            OVERRIDING SYSTEM VALUE
            VALUES (%s, %s, %s, %s, %s, %s, %s::pantry.transaction_reason, %s, %s, %s)
            """,
            (
                movement.tx_id,
                user_id,
                movement.ingredient_id,
                movement.recipe_id,
                movement.delta_qty,
                movement.photo_id,
                movement.reason,
                movement.at,
                movement.batch_id,
                movement.note,
            ),
        )
