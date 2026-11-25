import threading
from dataclasses import replace
from datetime import date

from app.modules.planner.contracts import MealEntry


class MemoryMealPlan:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._rows: dict[int, MealEntry] = {}
        self._next = 0

    def entries(self, user_id: int, start: date, end: date) -> list[MealEntry]:
        with self._lock:
            rows = [
                replace(row)
                for row in self._rows.values()
                if row.user_id == user_id and start <= row.day <= end
            ]
        return sorted(rows, key=lambda row: (row.day, row.slot, row.entry_id))

    def get(self, user_id: int, entry_id: int) -> MealEntry | None:
        with self._lock:
            row = self._rows.get(entry_id)
            return None if row is None or row.user_id != user_id else replace(row)

    def add(self, user_id: int, day: date, slot: str, recipe_id: int, servings: int) -> MealEntry:
        with self._lock:
            self._next += 1
            row = MealEntry(self._next, user_id, day, slot, recipe_id, servings)
            self._rows[row.entry_id] = row
            return replace(row)

    def save(self, entry: MealEntry) -> None:
        with self._lock:
            if entry.entry_id in self._rows:
                self._rows[entry.entry_id] = replace(entry)

    def remove(self, user_id: int, entry_id: int) -> MealEntry | None:
        with self._lock:
            row = self._rows.get(entry_id)
            if row is None or row.user_id != user_id:
                return None
            return self._rows.pop(entry_id)
