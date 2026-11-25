from dataclasses import dataclass
from decimal import Decimal
from typing import Protocol

CATEGORIES = frozenset(
    {"produce", "dairy", "meat", "seafood", "grain", "spice", "pantry", "beverage", "other"}
)
# Units an ingredient is stocked in (its base unit).
UNITS = frozenset({"g", "kg", "ml", "l", "pcs"})
# Units a recipe or a person may use. cup/tbsp/tsp need a conversion for solids.
MEASURES = frozenset(UNITS | {"cup", "tbsp", "tsp"})


@dataclass(frozen=True)
class Ingredient:
    ingredient_id: int
    name_fa: str
    name_en: str | None
    category: str
    unit: str
    calories_per_unit: Decimal | None
    default_shelf_life_days: int | None
    # None for the shared catalog; the user id for a user's custom ingredient.
    owner_id: int | None = None
    photo_id: int | None = None
    protein_per_unit: Decimal | None = None


@dataclass(frozen=True)
class IngredientDraft:
    name_fa: str
    name_en: str | None
    category: str
    unit: str
    calories_per_unit: Decimal | None
    protein_per_unit: Decimal | None
    default_shelf_life_days: int | None
    photo_id: int | None


class IngredientCatalog(Protocol):
    def list_ingredients(self, category: str | None = None, user_id: int | None = None) -> list[Ingredient]:
        """Shared ingredients plus user_id's own, sorted by Persian name."""

    def get_ingredient(self, ingredient_id: int) -> Ingredient | None:
        """One ingredient (shared or custom), or None when the id is unknown."""

    def get_ingredients(self, ingredient_ids: list[int]) -> dict[int, Ingredient]:
        """Known ingredients keyed by id. Unknown ids are omitted."""

    def add_custom(self, user_id: int, draft: IngredientDraft) -> Ingredient:
        """Store a new custom ingredient for user_id."""

    def update_custom(self, ingredient_id: int, draft: IngredientDraft) -> Ingredient:
        """Replace a custom ingredient's fields."""

    def delete_custom(self, ingredient_id: int) -> bool:
        """Remove a custom ingredient. False when something still uses it."""

    def conversions(self, ingredient_id: int) -> dict[str, Decimal]:
        """Stored conversions: base units in one of each unit."""

    def set_conversion(self, ingredient_id: int, unit: str, factor: Decimal) -> None:
        """Add or replace one conversion."""

    def remove_conversion(self, ingredient_id: int, unit: str) -> bool:
        """Remove one stored conversion. False when there was none."""
