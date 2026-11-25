from dataclasses import dataclass
from decimal import Decimal
from typing import Protocol

CATEGORIES = frozenset(
    {"produce", "dairy", "meat", "seafood", "grain", "spice", "pantry", "beverage", "other"}
)
UNITS = frozenset({"g", "kg", "ml", "l", "pcs"})


@dataclass(frozen=True)
class Ingredient:
    ingredient_id: int
    name_fa: str
    name_en: str | None
    category: str
    unit: str
    calories_per_unit: Decimal | None
    default_shelf_life_days: int | None


class IngredientCatalog(Protocol):
    def list_ingredients(self, category: str | None = None) -> list[Ingredient]:
        """Ingredients sorted by Persian name."""

    def get_ingredient(self, ingredient_id: int) -> Ingredient | None:
        """One ingredient, or None when the id is unknown."""

    def get_ingredients(self, ingredient_ids: list[int]) -> dict[int, Ingredient]:
        """Known ingredients keyed by id. Unknown ids are omitted."""
