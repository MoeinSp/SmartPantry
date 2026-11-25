"""Meal plan records and the ports the composition root fills in.

The planner never imports recipes or shopping: it reads recipe facts through a
``RecipePort`` and sends a week to a shopping list through a ``ShoppingPort``.
"""

from dataclasses import dataclass
from datetime import date
from typing import Literal, Protocol

Slot = Literal["breakfast", "lunch", "dinner", "snack"]
SLOTS: tuple[str, ...] = ("breakfast", "lunch", "dinner", "snack")


@dataclass
class MealEntry:
    entry_id: int
    user_id: int
    day: date
    slot: str
    recipe_id: int
    servings: int


@dataclass(frozen=True)
class RecipeBrief:
    recipe_id: int
    title: str
    servings: int
    minutes: int
    tags: tuple[str, ...] = ()


@dataclass(frozen=True)
class SentToShopping:
    list_id: int
    list_name: str
    added: int


class MealPlanStore(Protocol):
    def entries(self, user_id: int, start: date, end: date) -> list[MealEntry]: ...

    def get(self, user_id: int, entry_id: int) -> MealEntry | None: ...

    def add(self, user_id: int, day: date, slot: str, recipe_id: int, servings: int) -> MealEntry: ...

    def save(self, entry: MealEntry) -> None: ...

    def remove(self, user_id: int, entry_id: int) -> MealEntry | None: ...


class RecipePort(Protocol):
    def recipe(self, user_id: int, recipe_id: int) -> RecipeBrief | None: ...

    def suggestions(self, user_id: int, limit: int) -> list[RecipeBrief]: ...


class ShoppingPort(Protocol):
    def send(self, user_id: int, list_name: str, kind: str, plans: list[tuple[int, int]]) -> SentToShopping: ...
