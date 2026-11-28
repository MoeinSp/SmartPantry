"""Weekly meal plan: a calendar of recipes per day and slot, an automatic fill
from the user's suggestions, and one step to a shopping list for the week.

Weeks start on Saturday, as in the Iranian calendar.
"""

from collections import defaultdict
from datetime import date, timedelta

from app.modules.planner.contracts import SLOTS, MealEntry, MealPlanStore, RecipeBrief, RecipePort, ShoppingPort
from app.modules.planner.schemas import (
    AutoFillIn,
    DayOut,
    EntryIn,
    EntryOut,
    EntryPatch,
    ToShoppingIn,
    ToShoppingOut,
    WeekOut,
)
from app.shared.errors import BadRequestError, NotFoundError
from app.shared.jalali import to_jalali

_MAX_PER_SLOT = 3
_MAX_SERVINGS_ON_LIST = 50


def week_start(day: date) -> date:
    """The Saturday on or before ``day``."""
    return day - timedelta(days=(day.weekday() + 2) % 7)


def jalali_label(day: date) -> str:
    year, month, dom = to_jalali(day)
    return f"{year:04d}/{month:02d}/{dom:02d}"


def _today() -> date:
    return date.today()


class PlannerService:
    def __init__(self, store: MealPlanStore, recipes: RecipePort, shopping: ShoppingPort | None = None) -> None:
        self._store = store
        self._recipes = recipes
        self._shopping = shopping

    # ---- reads -------------------------------------------------------------

    def week(self, user_id: int, start: date | None = None) -> WeekOut:
        first = week_start(start or _today())
        last = first + timedelta(days=6)
        rows = self._store.entries(user_id, first, last)
        briefs = self._briefs(user_id, rows)
        by_day: dict[date, list[EntryOut]] = defaultdict(list)
        for row in rows:
            by_day[row.day].append(self._out(row, briefs.get(row.recipe_id)))
        days = []
        for offset in range(7):
            day = first + timedelta(days=offset)
            entries = sorted(by_day.get(day, []), key=lambda item: (SLOTS.index(item.slot), item.entry_id))
            days.append(DayOut(day=day, jalali=jalali_label(day), weekday=offset, entries=entries))
        return WeekOut(start=first, end=last, days=days, meal_count=len(rows))

    # ---- edits -------------------------------------------------------------

    def add(self, user_id: int, body: EntryIn) -> EntryOut:
        brief = self._recipe(user_id, body.recipe_id)
        self._room_in(user_id, body.day, body.slot)
        row = self._store.add(user_id, body.day, body.slot, body.recipe_id, body.servings)
        return self._out(row, brief)

    def update(self, user_id: int, entry_id: int, body: EntryPatch) -> EntryOut:
        row = self._own(user_id, entry_id)
        moved = (body.day is not None and body.day != row.day) or (body.slot is not None and body.slot != row.slot)
        if body.day is not None:
            row.day = body.day
        if body.slot is not None:
            row.slot = body.slot
        if body.servings is not None:
            row.servings = body.servings
        if moved:
            self._room_in(user_id, row.day, row.slot, ignore=entry_id)
        self._store.save(row)
        return self._out(row, self._recipes.recipe(user_id, row.recipe_id))

    def remove(self, user_id: int, entry_id: int) -> EntryOut:
        row = self._store.remove(user_id, entry_id)
        if row is None:
            raise NotFoundError("meal not found")
        return self._out(row, self._recipes.recipe(user_id, row.recipe_id))

    def clear(self, user_id: int, start: date | None = None) -> WeekOut:
        first = week_start(start or _today())
        for row in self._store.entries(user_id, first, first + timedelta(days=6)):
            self._store.remove(user_id, row.entry_id)
        return self.week(user_id, first)

    def autofill(self, user_id: int, body: AutoFillIn) -> WeekOut:
        """Put a suggested recipe in every empty slot of the week, without
        repeating a recipe until the suggestions run out."""
        first = week_start(body.start or _today())
        suggestions = self._recipes.suggestions(user_id, 30)
        if not suggestions:
            raise BadRequestError("دستوری برای پیشنهاد نیست")
        existing = self._store.entries(user_id, first, first + timedelta(days=6))
        taken = {(row.day, row.slot) for row in existing}
        used = {row.recipe_id for row in existing}
        pool = [brief for brief in suggestions if brief.recipe_id not in used] or list(suggestions)
        slots = [slot for slot in SLOTS if slot in set(body.slots)]
        turn = 0
        for offset in range(7):
            day = first + timedelta(days=offset)
            for slot in slots:
                if (day, slot) in taken:
                    continue
                brief = _pick(pool, slot, turn)
                turn += 1
                self._store.add(user_id, day, slot, brief.recipe_id, body.servings)
        return self.week(user_id, first)

    def to_shopping(self, user_id: int, body: ToShoppingIn) -> ToShoppingOut:
        """A new weekly list with every planned recipe of the week, filled with
        what the pantry is short of."""
        if self._shopping is None:
            raise BadRequestError("خرید در دسترس نیست")
        first = week_start(body.start or _today())
        rows = self._store.entries(user_id, first, first + timedelta(days=6))
        if not rows:
            raise BadRequestError("برنامهٔ این هفته خالی است")
        servings: dict[int, int] = defaultdict(int)
        for row in rows:
            servings[row.recipe_id] += row.servings
        plans = [(recipe_id, min(total, _MAX_SERVINGS_ON_LIST)) for recipe_id, total in sorted(servings.items())]
        name = body.list_name or f"خرید هفتهٔ {jalali_label(first)}"
        sent = self._shopping.send(user_id, name, "weekly", plans)
        return ToShoppingOut(list_id=sent.list_id, list_name=sent.list_name, added=sent.added, recipes=len(plans))

    # ---- helpers -----------------------------------------------------------

    def _own(self, user_id: int, entry_id: int) -> MealEntry:
        row = self._store.get(user_id, entry_id)
        if row is None:
            raise NotFoundError("meal not found")
        return row

    def _recipe(self, user_id: int, recipe_id: int) -> RecipeBrief:
        brief = self._recipes.recipe(user_id, recipe_id)
        if brief is None:
            raise NotFoundError("recipe not found")
        return brief

    def _room_in(self, user_id: int, day: date, slot: str, ignore: int | None = None) -> None:
        same = [row for row in self._store.entries(user_id, day, day) if row.slot == slot and row.entry_id != ignore]
        if len(same) >= _MAX_PER_SLOT:
            raise BadRequestError("این وعده پر است")

    def _briefs(self, user_id: int, rows: list[MealEntry]) -> dict[int, RecipeBrief | None]:
        return {recipe_id: self._recipes.recipe(user_id, recipe_id) for recipe_id in {row.recipe_id for row in rows}}

    @staticmethod
    def _out(row: MealEntry, brief: RecipeBrief | None) -> EntryOut:
        return EntryOut(
            entry_id=row.entry_id,
            day=row.day,
            slot=row.slot,
            recipe_id=row.recipe_id,
            title=brief.title if brief else "دستور حذف‌شده",
            servings=row.servings,
            minutes=brief.minutes if brief else 0,
        )


def _pick(pool: list[RecipeBrief], slot: str, turn: int) -> RecipeBrief:
    """Prefer a recipe tagged for the slot (breakfast for breakfast...), in
    suggestion order, cycling so the week stays varied."""
    tagged = [brief for brief in pool if slot in brief.tags]
    choices = tagged or pool
    return choices[turn % len(choices)]
