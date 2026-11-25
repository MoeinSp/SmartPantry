import threading
from dataclasses import replace
from datetime import datetime, timezone

from app.modules.pantry.ledger import Intake
from app.modules.recipes.contracts import CookEvent, Recipe, RecipeDraft, RecipeMeta
from app.modules.recipes.seed_data import BY_ID, RECIPES

# Personal recipe ids start well above the shared book so the two never collide.
_FIRST_CUSTOM_ID = 1000


class MemoryRecipeBook:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._custom: dict[int, Recipe] = {}
        self._meta: dict[tuple[int, int], RecipeMeta] = {}
        self._cooks: dict[int, CookEvent] = {}
        self._next_recipe = _FIRST_CUSTOM_ID
        self._next_cook = 0

    def list_recipes(self, max_cook_time_min: int | None = None, user_id: int | None = None) -> list[Recipe]:
        with self._lock:
            own = [r for r in self._custom.values() if user_id is not None and r.owner_id == user_id]
        rows = [*RECIPES, *own]
        if max_cook_time_min is not None:
            rows = [recipe for recipe in rows if recipe.cook_time_min <= max_cook_time_min]
        return sorted(rows, key=lambda recipe: (recipe.title, recipe.recipe_id))

    def get_recipe(self, recipe_id: int) -> Recipe | None:
        with self._lock:
            return BY_ID.get(recipe_id) or self._custom.get(recipe_id)

    def add_recipe(self, user_id: int, draft: RecipeDraft) -> Recipe:
        with self._lock:
            self._next_recipe += 1
            recipe = _from_draft(self._next_recipe, user_id, draft)
            self._custom[recipe.recipe_id] = recipe
            return recipe

    def update_recipe(self, recipe_id: int, draft: RecipeDraft) -> Recipe:
        with self._lock:
            recipe = _from_draft(recipe_id, self._custom[recipe_id].owner_id, draft)
            self._custom[recipe_id] = recipe
            return recipe

    def delete_recipe(self, recipe_id: int) -> None:
        with self._lock:
            self._custom.pop(recipe_id, None)
            for key in [key for key in self._meta if key[1] == recipe_id]:
                del self._meta[key]
            for event_id, event in list(self._cooks.items()):
                if event.recipe_id == recipe_id:
                    self._cooks[event_id] = replace(event, recipe_id=None)

    def meta_for(self, user_id: int, recipe_ids: list[int]) -> dict[int, RecipeMeta]:
        with self._lock:
            return {rid: self._meta[(user_id, rid)] for rid in recipe_ids if (user_id, rid) in self._meta}

    def set_meta(self, user_id: int, recipe_id: int, meta: RecipeMeta) -> None:
        with self._lock:
            self._meta[(user_id, recipe_id)] = meta

    def add_cook(self, user_id: int, recipe_id: int, servings: int, items: tuple[Intake, ...]) -> CookEvent:
        with self._lock:
            self._next_cook += 1
            event = CookEvent(self._next_cook, user_id, recipe_id, servings, datetime.now(timezone.utc), None, items)
            self._cooks[event.event_id] = event
            return event

    def get_cook(self, event_id: int) -> CookEvent | None:
        with self._lock:
            return self._cooks.get(event_id)

    def mark_undone(self, event_id: int, at: datetime) -> None:
        with self._lock:
            self._cooks[event_id] = replace(self._cooks[event_id], undone_at=at)

    def list_cooks(self, user_id: int) -> list[CookEvent]:
        with self._lock:
            rows = [event for event in self._cooks.values() if event.user_id == user_id]
        return sorted(rows, key=lambda event: (event.cooked_at, event.event_id), reverse=True)


def _from_draft(recipe_id: int, owner_id: int | None, draft: RecipeDraft) -> Recipe:
    return Recipe(
        recipe_id=recipe_id,
        title=draft.title,
        prep_time_min=draft.prep_time_min,
        cook_time_min=draft.cook_time_min,
        difficulty=draft.difficulty,
        instructions="\n".join(step.body for step in draft.steps),
        lines=draft.lines,
        servings=draft.servings,
        owner_id=owner_id,
        photo_id=draft.photo_id,
        steps=draft.steps,
        tags=draft.tags,
    )
