from datetime import date

from pydantic import BaseModel, Field

from app.modules.planner.contracts import Slot


class EntryOut(BaseModel):
    entry_id: int
    day: date
    slot: str
    recipe_id: int
    title: str
    servings: int
    minutes: int = 0


class DayOut(BaseModel):
    day: date
    # Jalali date as "1405/09/04", for display.
    jalali: str
    weekday: int
    entries: list[EntryOut]


class WeekOut(BaseModel):
    start: date
    end: date
    days: list[DayOut]
    meal_count: int


class EntryIn(BaseModel):
    day: date
    slot: Slot
    recipe_id: int
    servings: int = Field(default=2, ge=1, le=50)


class EntryPatch(BaseModel):
    day: date | None = None
    slot: Slot | None = None
    servings: int | None = Field(default=None, ge=1, le=50)


class AutoFillIn(BaseModel):
    start: date | None = None
    slots: list[Slot] = Field(default_factory=lambda: ["lunch", "dinner"], min_length=1)
    servings: int = Field(default=2, ge=1, le=50)


class ToShoppingIn(BaseModel):
    start: date | None = None
    list_name: str | None = Field(default=None, min_length=1, max_length=80)


class ToShoppingOut(BaseModel):
    list_id: int
    list_name: str
    added: int
    recipes: int
