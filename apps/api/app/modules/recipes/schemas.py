from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Difficulty = Literal["easy", "medium", "hard"]
TAGS = ("breakfast", "lunch", "dinner", "snack", "dessert", "vegetarian", "vegan", "quick")


# ---- responses -------------------------------------------------------------


class RecipeSummaryOut(BaseModel):
    recipe_id: int
    title: str
    prep_time_min: int
    cook_time_min: int
    difficulty: str
    match_percentage: str
    available_items: int
    total_needed: int
    servings: int = 2
    tags: list[str] = []
    is_custom: bool = False
    is_favorite: bool = False
    rating: int | None = None
    photo_id: int | None = None
    # Required ingredients the user has that expire within a few days.
    expiring_items: int = 0


class SuggestionOut(RecipeSummaryOut):
    score: str
    reasons: list[str]


class RecipeItemOut(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    required_qty: str
    on_hand_qty: str
    is_optional: bool
    is_missing: bool = False


class StepOut(BaseModel):
    position: int
    body: str
    timer_sec: int | None = None


class NutritionOut(BaseModel):
    calories: str
    calories_per_serving: str
    protein: str | None
    protein_per_serving: str | None
    # False when some ingredient has no calorie figure, so the total is a lower bound.
    complete: bool


class RecipeOut(RecipeSummaryOut):
    instructions: str
    items: list[RecipeItemOut]
    steps: list[StepOut] = []
    base_servings: int = 2
    note: str | None = None
    nutrition: NutritionOut | None = None


class MetaOut(BaseModel):
    recipe_id: int
    is_favorite: bool
    rating: int | None
    note: str | None


class CookLineOut(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    need: str
    have: str
    after: str
    # ok: will be taken. short: a required item the pantry cannot cover.
    # skipped: an optional item the pantry cannot cover; the cook goes ahead without it.
    status: Literal["ok", "short", "skipped"]
    is_optional: bool


class CookPreviewOut(BaseModel):
    recipe_id: int
    servings: int
    can_cook: bool
    lines: list[CookLineOut]


class CookTakenOut(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    qty: str


class CookEventOut(BaseModel):
    event_id: int
    recipe_id: int | None
    title: str | None
    servings: int
    cooked_at: datetime
    undone_at: datetime | None
    can_undo: bool
    taken: list[CookTakenOut]


class MissingOut(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    qty_needed: str


# ---- requests --------------------------------------------------------------


class LineIn(BaseModel):
    ingredient_id: int
    qty: str = Field(max_length=20)
    # Defaults to the ingredient's own unit. Other units go through the conversion table.
    unit: str | None = Field(default=None, max_length=8)
    is_optional: bool = False


class StepIn(BaseModel):
    body: str = Field(min_length=1, max_length=500)
    timer_sec: int | None = Field(default=None, ge=1, le=86400)


class RecipeIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    prep_time_min: int = Field(default=0, ge=0, le=1440)
    cook_time_min: int = Field(default=0, ge=0, le=1440)
    difficulty: Difficulty = "easy"
    servings: int = Field(default=2, ge=1, le=50)
    photo_id: int | None = None
    steps: list[StepIn] = Field(min_length=1, max_length=30)
    tags: list[str] = Field(default_factory=list, max_length=8)
    items: list[LineIn] = Field(min_length=1, max_length=50)


class SharedRecipeOut(BaseModel):
    """A row of the shared recipe book in the admin panel."""

    recipe_id: int
    title: str
    prep_time_min: int
    cook_time_min: int
    difficulty: str
    servings: int
    tags: list[str]
    ingredients: int
    steps: int


class MetaIn(BaseModel):
    """Fields left out keep their value. rating: null clears the rating."""

    is_favorite: bool | None = None
    rating: int | None = Field(default=None, ge=1, le=5)
    note: str | None = Field(default=None, max_length=500)


class ServingsIn(BaseModel):
    servings: int | None = Field(default=None, ge=1, le=50)
