from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Protocol

from app.modules.pantry.ledger import Intake


@dataclass(frozen=True)
class RecipeLine:
    ingredient_id: int
    # Always in the ingredient's base unit, for the recipe's own servings.
    required_qty: Decimal
    is_optional: bool


@dataclass(frozen=True)
class Step:
    body: str
    timer_sec: int | None = None


@dataclass(frozen=True)
class Recipe:
    recipe_id: int
    title: str
    prep_time_min: int
    cook_time_min: int
    difficulty: str
    instructions: str
    lines: tuple[RecipeLine, ...]
    servings: int = 2
    # None for the shared recipe book; the author for a personal recipe.
    owner_id: int | None = None
    photo_id: int | None = None
    steps: tuple[Step, ...] = ()
    tags: tuple[str, ...] = ()


@dataclass(frozen=True)
class RecipeDraft:
    title: str
    prep_time_min: int
    cook_time_min: int
    difficulty: str
    servings: int
    photo_id: int | None
    steps: tuple[Step, ...]
    tags: tuple[str, ...]
    lines: tuple[RecipeLine, ...]


@dataclass(frozen=True)
class RecipeMeta:
    is_favorite: bool = False
    rating: int | None = None
    note: str | None = None


@dataclass(frozen=True)
class CookEvent:
    event_id: int
    user_id: int
    recipe_id: int | None
    servings: int
    cooked_at: datetime
    undone_at: datetime | None
    # What the cook took from each batch, with the batch's location and dates.
    items: tuple[Intake, ...]


class RecipeBook(Protocol):
    def list_recipes(self, max_cook_time_min: int | None = None, user_id: int | None = None) -> list[Recipe]:
        """Shared recipes plus user_id's own, sorted by title. Lines are included."""

    def get_recipe(self, recipe_id: int) -> Recipe | None:
        """One recipe, or None when the id is unknown."""

    def add_recipe(self, user_id: int, draft: RecipeDraft) -> Recipe:
        """Store a personal recipe."""

    def update_recipe(self, recipe_id: int, draft: RecipeDraft) -> Recipe:
        """Replace a personal recipe, its lines, steps and tags."""

    def delete_recipe(self, recipe_id: int) -> None:
        """Remove a personal recipe."""

    def add_shared(self, draft: RecipeDraft) -> Recipe:
        ...

    def update_shared(self, recipe_id: int, draft: RecipeDraft) -> Recipe | None:
        ...

    def delete_shared(self, recipe_id: int) -> bool:
        ...

    def meta_for(self, user_id: int, recipe_ids: list[int]) -> dict[int, RecipeMeta]:
        """The user's favorite flag, rating and note per recipe. Missing ids have none."""

    def set_meta(self, user_id: int, recipe_id: int, meta: RecipeMeta) -> None:
        """Save the user's favorite flag, rating and note for one recipe."""

    def add_cook(self, user_id: int, recipe_id: int, servings: int, items: tuple[Intake, ...]) -> CookEvent:
        """Record one cook and what it took."""

    def get_cook(self, event_id: int) -> CookEvent | None:
        """One cook event, or None."""

    def mark_undone(self, event_id: int, at: datetime) -> None:
        """Mark a cook as undone."""

    def list_cooks(self, user_id: int) -> list[CookEvent]:
        """The user's cooks, newest first."""
