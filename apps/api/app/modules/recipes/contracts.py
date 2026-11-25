from dataclasses import dataclass
from decimal import Decimal
from typing import Protocol


@dataclass(frozen=True)
class RecipeLine:
    ingredient_id: int
    required_qty: Decimal
    is_optional: bool


@dataclass(frozen=True)
class Recipe:
    recipe_id: int
    title: str
    prep_time_min: int
    cook_time_min: int
    difficulty: str
    instructions: str
    lines: tuple[RecipeLine, ...]


class RecipeBook(Protocol):
    def list_recipes(self, max_cook_time_min: int | None = None) -> list[Recipe]:
        """Recipes sorted by title. Lines are included."""

    def get_recipe(self, recipe_id: int) -> Recipe | None:
        """One recipe, or None when the id is unknown."""
