from contextlib import AbstractContextManager
from datetime import date
from decimal import Decimal

import psycopg

from app.modules.shopping.lines import DEFAULT_LIST_NAME, ListRow, PlanRow, Purchase, PurchaseItem, ShoppingLine
from app.shared.db import connect
from app.shared.errors import NotFoundError

_LINE = "item_id, list_id, user_id, ingredient_id, qty_needed, is_auto_generated, is_bought, note, checked"
_LIST = "list_id, user_id, name, kind, is_default, share_token"


class PostgresShoppingList:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    # ---- the low-stock port and the flat list -----------------------------

    def list_open(self, user_id: int) -> list[ShoppingLine]:
        query = f"""
            SELECT {_LINE} FROM shopping.items
            WHERE user_id = %(user_id)s AND is_bought = FALSE
            ORDER BY item_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"user_id": user_id}).fetchall()
        return [_line(row) for row in rows]

    def ensure_open_line(self, user_id: int, ingredient_id: int, qty_needed: Decimal) -> None:
        query = """
            INSERT INTO shopping.items (user_id, list_id, ingredient_id, qty_needed, is_auto_generated)
            SELECT %(user_id)s::bigint, %(list_id)s::bigint, %(ingredient_id)s::bigint, %(qty)s::numeric, TRUE
            WHERE NOT EXISTS (
                SELECT 1 FROM shopping.items
                WHERE user_id = %(user_id)s AND ingredient_id = %(ingredient_id)s AND is_bought = FALSE
            )
            ON CONFLICT (list_id, ingredient_id) WHERE is_bought = FALSE
            DO NOTHING
        """
        with self._connect() as conn:
            default = _default(conn, user_id)
            conn.execute(
                query,
                {"user_id": user_id, "list_id": default.list_id, "ingredient_id": ingredient_id, "qty": qty_needed},
            )

    def mark_bought(self, user_id: int, ingredient_id: int) -> None:
        query = """
            UPDATE shopping.items
            SET is_bought = TRUE, bought_at = CURRENT_TIMESTAMP
            WHERE item_id = (
                SELECT i.item_id
                FROM shopping.items AS i
                JOIN shopping.lists AS l ON l.list_id = i.list_id
                WHERE i.user_id = %(user_id)s AND i.ingredient_id = %(ingredient_id)s AND i.is_bought = FALSE
                ORDER BY l.is_default DESC, i.item_id
                LIMIT 1
            )
        """
        with self._connect() as conn:
            result = conn.execute(query, {"user_id": user_id, "ingredient_id": ingredient_id})
            if result.rowcount == 0:
                raise NotFoundError("open shopping line not found")

    # ---- lists --------------------------------------------------------------

    def lists(self, user_id: int) -> list[ListRow]:
        query = f"SELECT {_LIST} FROM shopping.lists WHERE user_id = %(user_id)s ORDER BY is_default DESC, list_id"
        with self._connect() as conn:
            _default(conn, user_id)
            rows = conn.execute(query, {"user_id": user_id}).fetchall()
        return [_list(row) for row in rows]

    def get_list(self, user_id: int, list_id: int) -> ListRow | None:
        query = f"SELECT {_LIST} FROM shopping.lists WHERE list_id = %(list_id)s AND user_id = %(user_id)s"
        with self._connect() as conn:
            row = conn.execute(query, {"list_id": list_id, "user_id": user_id}).fetchone()
        return None if row is None else _list(row)

    def add_list(self, user_id: int, name: str, kind: str) -> ListRow:
        query = f"""
            INSERT INTO shopping.lists (user_id, name, kind, is_default)
            VALUES (%(user_id)s, %(name)s, %(kind)s, FALSE)
            RETURNING {_LIST}
        """
        with self._connect() as conn:
            _default(conn, user_id)
            row = conn.execute(query, {"user_id": user_id, "name": name, "kind": kind}).fetchone()
        return _list(row)

    def save_list(self, row: ListRow) -> None:
        query = """
            UPDATE shopping.lists
            SET name = %(name)s, kind = %(kind)s, share_token = %(token)s
            WHERE list_id = %(list_id)s AND user_id = %(user_id)s
        """
        with self._connect() as conn:
            conn.execute(
                query,
                {
                    "name": row.name,
                    "kind": row.kind,
                    "token": row.share_token,
                    "list_id": row.list_id,
                    "user_id": row.user_id,
                },
            )

    def delete_list(self, user_id: int, list_id: int) -> None:
        # Lines and plans cascade; purchases keep their history with list_id set to NULL.
        query = "DELETE FROM shopping.lists WHERE list_id = %(list_id)s AND user_id = %(user_id)s AND NOT is_default"
        with self._connect() as conn:
            conn.execute(query, {"list_id": list_id, "user_id": user_id})

    def list_by_token(self, token: str) -> ListRow | None:
        query = f"SELECT {_LIST} FROM shopping.lists WHERE share_token = %(token)s"
        with self._connect() as conn:
            row = conn.execute(query, {"token": token}).fetchone()
        return None if row is None else _list(row)

    # ---- lines --------------------------------------------------------------

    def lines(self, user_id: int, list_id: int) -> list[ShoppingLine]:
        query = f"""
            SELECT {_LINE} FROM shopping.items
            WHERE user_id = %(user_id)s AND list_id = %(list_id)s AND is_bought = FALSE
            ORDER BY item_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"user_id": user_id, "list_id": list_id}).fetchall()
        return [_line(row) for row in rows]

    def get_line(self, user_id: int, item_id: int) -> ShoppingLine | None:
        query = f"""
            SELECT {_LINE} FROM shopping.items
            WHERE item_id = %(item_id)s AND user_id = %(user_id)s AND is_bought = FALSE
        """
        with self._connect() as conn:
            row = conn.execute(query, {"item_id": item_id, "user_id": user_id}).fetchone()
        return None if row is None else _line(row)

    def add_line(
        self, user_id: int, list_id: int, ingredient_id: int, qty: Decimal, note: str | None, auto: bool
    ) -> ShoppingLine:
        grow = f"""
            UPDATE shopping.items
            SET qty_needed = qty_needed + %(qty)s,
                note = COALESCE(%(note)s::varchar, note),
                is_auto_generated = is_auto_generated AND %(auto)s
            WHERE list_id = %(list_id)s AND ingredient_id = %(ingredient_id)s AND is_bought = FALSE
            RETURNING {_LINE}
        """
        insert = f"""
            INSERT INTO shopping.items (user_id, list_id, ingredient_id, qty_needed, is_auto_generated, note)
            VALUES (%(user_id)s, %(list_id)s, %(ingredient_id)s, %(qty)s, %(auto)s, %(note)s)
            RETURNING {_LINE}
        """
        params = {
            "user_id": user_id,
            "list_id": list_id,
            "ingredient_id": ingredient_id,
            "qty": qty,
            "note": note,
            "auto": auto,
        }
        with self._connect() as conn:
            row = conn.execute(grow, params).fetchone()
            if row is None:
                row = conn.execute(insert, params).fetchone()
        return _line(row)

    def save_line(self, line: ShoppingLine) -> None:
        query = """
            UPDATE shopping.items
            SET qty_needed = %(qty)s, note = %(note)s, checked = %(checked)s
            WHERE item_id = %(item_id)s AND user_id = %(user_id)s AND is_bought = FALSE
        """
        with self._connect() as conn:
            result = conn.execute(
                query,
                {
                    "qty": line.qty_needed,
                    "note": line.note,
                    "checked": line.checked,
                    "item_id": line.item_id,
                    "user_id": line.user_id,
                },
            )
            if result.rowcount == 0:
                raise NotFoundError("shopping line not found")

    def remove_line(self, user_id: int, item_id: int) -> ShoppingLine | None:
        query = f"""
            DELETE FROM shopping.items
            WHERE item_id = %(item_id)s AND user_id = %(user_id)s AND is_bought = FALSE
            RETURNING {_LINE}
        """
        with self._connect() as conn:
            row = conn.execute(query, {"item_id": item_id, "user_id": user_id}).fetchone()
        return None if row is None else _line(row)

    # ---- planned recipes ----------------------------------------------------

    def plans(self, list_id: int) -> list[PlanRow]:
        query = """
            SELECT list_id, recipe_id, servings FROM shopping.list_plans
            WHERE list_id = %(list_id)s ORDER BY recipe_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"list_id": list_id}).fetchall()
        return [PlanRow(row["list_id"], row["recipe_id"], row["servings"]) for row in rows]

    def set_plan(self, list_id: int, recipe_id: int, servings: int) -> None:
        query = """
            INSERT INTO shopping.list_plans (list_id, recipe_id, servings)
            VALUES (%(list_id)s, %(recipe_id)s, %(servings)s)
            ON CONFLICT (list_id, recipe_id) DO UPDATE SET servings = EXCLUDED.servings
        """
        with self._connect() as conn:
            conn.execute(query, {"list_id": list_id, "recipe_id": recipe_id, "servings": servings})

    def remove_plan(self, list_id: int, recipe_id: int) -> bool:
        query = "DELETE FROM shopping.list_plans WHERE list_id = %(list_id)s AND recipe_id = %(recipe_id)s"
        with self._connect() as conn:
            return conn.execute(query, {"list_id": list_id, "recipe_id": recipe_id}).rowcount > 0

    # ---- purchases and budget -----------------------------------------------

    def record_purchase(
        self,
        user_id: int,
        list_id: int | None,
        store_id: int | None,
        purchased_on: date,
        items: list[PurchaseItem],
        close_item_ids: list[int],
    ) -> Purchase:
        bought = tuple(items)
        total = sum((item.line_total for item in bought if item.line_total is not None), Decimal(0))
        with self._connect() as conn:
            row = conn.execute(
                """
                INSERT INTO shopping.purchases (user_id, list_id, store_id, purchased_on, total_amount)
                VALUES (%(user_id)s, %(list_id)s, %(store_id)s, %(purchased_on)s, %(total)s)
                RETURNING purchase_id
                """,
                {
                    "user_id": user_id,
                    "list_id": list_id,
                    "store_id": store_id,
                    "purchased_on": purchased_on,
                    "total": total,
                },
            ).fetchone()
            purchase_id = row["purchase_id"]
            for item in bought:
                conn.execute(
                    """
                    INSERT INTO shopping.purchase_items (purchase_id, ingredient_id, qty, unit_price)
                    VALUES (%(purchase_id)s, %(ingredient_id)s, %(qty)s, %(unit_price)s)
                    """,
                    {
                        "purchase_id": purchase_id,
                        "ingredient_id": item.ingredient_id,
                        "qty": item.qty,
                        "unit_price": item.unit_price,
                    },
                )
            conn.execute(
                """
                UPDATE shopping.items
                SET is_bought = TRUE, bought_at = CURRENT_TIMESTAMP, purchase_id = %(purchase_id)s
                WHERE user_id = %(user_id)s AND item_id = ANY(%(ids)s::bigint[]) AND is_bought = FALSE
                """,
                {"purchase_id": purchase_id, "user_id": user_id, "ids": list(close_item_ids)},
            )
        return Purchase(purchase_id, user_id, list_id, store_id, purchased_on, bought)

    def purchases(self, user_id: int, since: date | None = None) -> list[Purchase]:
        query = """
            SELECT p.purchase_id, p.user_id, p.list_id, p.store_id, p.purchased_on,
                   pi.ingredient_id, pi.qty, pi.unit_price
            FROM shopping.purchases AS p
            LEFT JOIN shopping.purchase_items AS pi ON pi.purchase_id = p.purchase_id
            WHERE p.user_id = %(user_id)s
              AND (%(since)s::date IS NULL OR p.purchased_on >= %(since)s::date)
            ORDER BY p.purchased_on, p.purchase_id, pi.purchase_item_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"user_id": user_id, "since": since}).fetchall()
        heads: dict[int, dict] = {}
        items: dict[int, list[PurchaseItem]] = {}
        for row in rows:
            purchase_id = row["purchase_id"]
            if purchase_id not in heads:
                heads[purchase_id] = row
                items[purchase_id] = []
            if row["ingredient_id"] is not None:
                items[purchase_id].append(PurchaseItem(row["ingredient_id"], row["qty"], row["unit_price"]))
        return [
            Purchase(
                purchase_id,
                head["user_id"],
                head["list_id"],
                head["store_id"],
                head["purchased_on"],
                tuple(items[purchase_id]),
            )
            for purchase_id, head in heads.items()
        ]

    def get_budget(self, user_id: int) -> Decimal | None:
        query = "SELECT monthly_amount FROM shopping.budgets WHERE user_id = %(user_id)s"
        with self._connect() as conn:
            row = conn.execute(query, {"user_id": user_id}).fetchone()
        return None if row is None else row["monthly_amount"]

    def set_budget(self, user_id: int, amount: Decimal | None) -> None:
        with self._connect() as conn:
            if amount is None:
                conn.execute("DELETE FROM shopping.budgets WHERE user_id = %(user_id)s", {"user_id": user_id})
                return
            conn.execute(
                """
                INSERT INTO shopping.budgets (user_id, monthly_amount)
                VALUES (%(user_id)s, %(amount)s)
                ON CONFLICT (user_id)
                DO UPDATE SET monthly_amount = EXCLUDED.monthly_amount, updated_at = CURRENT_TIMESTAMP
                """,
                {"user_id": user_id, "amount": amount},
            )

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


def _default(conn: psycopg.Connection, user_id: int) -> ListRow:
    conn.execute(
        """
        INSERT INTO shopping.lists (user_id, name, kind, is_default)
        VALUES (%(user_id)s, %(name)s, 'daily', TRUE)
        ON CONFLICT (user_id) WHERE is_default DO NOTHING
        """,
        {"user_id": user_id, "name": DEFAULT_LIST_NAME},
    )
    row = conn.execute(
        f"SELECT {_LIST} FROM shopping.lists WHERE user_id = %(user_id)s AND is_default",
        {"user_id": user_id},
    ).fetchone()
    return _list(row)


def _list(row: dict) -> ListRow:
    return ListRow(
        list_id=row["list_id"],
        user_id=row["user_id"],
        name=row["name"],
        kind=row["kind"],
        is_default=row["is_default"],
        share_token=row["share_token"],
    )


def _line(row: dict) -> ShoppingLine:
    return ShoppingLine(
        user_id=row["user_id"],
        ingredient_id=row["ingredient_id"],
        qty_needed=row["qty_needed"],
        is_auto_generated=row["is_auto_generated"],
        is_bought=row["is_bought"],
        item_id=row["item_id"],
        list_id=row["list_id"],
        note=row["note"],
        checked=row["checked"],
    )
