from contextlib import AbstractContextManager
from datetime import date

import psycopg

from app.modules.planner.contracts import MealEntry
from app.shared.db import connect

_COLUMNS = "entry_id, user_id, day, slot, recipe_id, servings"


class PostgresMealPlan:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def entries(self, user_id: int, start: date, end: date) -> list[MealEntry]:
        query = f"""
            SELECT {_COLUMNS}
            FROM planner.meal_entries
            WHERE user_id = %(user_id)s AND day BETWEEN %(start)s AND %(end)s
            ORDER BY day, slot, entry_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"user_id": user_id, "start": start, "end": end}).fetchall()
        return [_entry(row) for row in rows]

    def get(self, user_id: int, entry_id: int) -> MealEntry | None:
        query = f"SELECT {_COLUMNS} FROM planner.meal_entries WHERE user_id = %(user_id)s AND entry_id = %(entry_id)s"
        with self._connect() as conn:
            row = conn.execute(query, {"user_id": user_id, "entry_id": entry_id}).fetchone()
        return None if row is None else _entry(row)

    def add(self, user_id: int, day: date, slot: str, recipe_id: int, servings: int) -> MealEntry:
        query = f"""
            INSERT INTO planner.meal_entries (user_id, day, slot, recipe_id, servings)
            VALUES (%(user_id)s, %(day)s, %(slot)s, %(recipe_id)s, %(servings)s)
            RETURNING {_COLUMNS}
        """
        params = {"user_id": user_id, "day": day, "slot": slot, "recipe_id": recipe_id, "servings": servings}
        with self._connect() as conn:
            row = conn.execute(query, params).fetchone()
        assert row is not None
        return _entry(row)

    def save(self, entry: MealEntry) -> None:
        query = """
            UPDATE planner.meal_entries
            SET day = %(day)s, slot = %(slot)s, servings = %(servings)s
            WHERE user_id = %(user_id)s AND entry_id = %(entry_id)s
        """
        params = {
            "day": entry.day,
            "slot": entry.slot,
            "servings": entry.servings,
            "user_id": entry.user_id,
            "entry_id": entry.entry_id,
        }
        with self._connect() as conn:
            conn.execute(query, params)

    def remove(self, user_id: int, entry_id: int) -> MealEntry | None:
        query = f"""
            DELETE FROM planner.meal_entries
            WHERE user_id = %(user_id)s AND entry_id = %(entry_id)s
            RETURNING {_COLUMNS}
        """
        with self._connect() as conn:
            row = conn.execute(query, {"user_id": user_id, "entry_id": entry_id}).fetchone()
        return None if row is None else _entry(row)

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


def _entry(row: dict) -> MealEntry:
    return MealEntry(
        entry_id=int(row["entry_id"]),
        user_id=int(row["user_id"]),
        day=row["day"],
        slot=str(row["slot"]),
        recipe_id=int(row["recipe_id"]),
        servings=int(row["servings"]),
    )
