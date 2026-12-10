import threading
from dataclasses import replace
from decimal import Decimal

from app.modules.catalog.contracts import Ingredient, IngredientDraft
from app.modules.catalog.seed_data import BY_ID

# Custom ids start well above the shared catalog so the two never collide.
_FIRST_CUSTOM_ID = 1000


class MemoryIngredientCatalog:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._shared: dict[int, Ingredient] = dict(BY_ID)
        self._custom: dict[int, Ingredient] = {}
        self._conversions: dict[int, dict[str, Decimal]] = {}
        self._next_id = _FIRST_CUSTOM_ID

    def list_ingredients(self, category: str | None = None, user_id: int | None = None) -> list[Ingredient]:
        with self._lock:
            own = [item for item in self._custom.values() if user_id is not None and item.owner_id == user_id]
            shared = list(self._shared.values())
        rows = [*shared, *own]
        if category is not None:
            rows = [item for item in rows if item.category == category]
        return sorted(rows, key=lambda item: (item.name_fa, item.ingredient_id))

    def get_ingredient(self, ingredient_id: int) -> Ingredient | None:
        with self._lock:
            return self._shared.get(ingredient_id) or self._custom.get(ingredient_id)

    def get_ingredients(self, ingredient_ids: list[int]) -> dict[int, Ingredient]:
        found: dict[int, Ingredient] = {}
        with self._lock:
            for item_id in ingredient_ids:
                item = self._shared.get(item_id) or self._custom.get(item_id)
                if item is not None:
                    found[item_id] = item
        return found

    def add_custom(self, user_id: int, draft: IngredientDraft) -> Ingredient:
        with self._lock:
            self._next_id += 1
            item = Ingredient(
                ingredient_id=self._next_id,
                name_fa=draft.name_fa,
                name_en=draft.name_en,
                category=draft.category,
                unit=draft.unit,
                calories_per_unit=draft.calories_per_unit,
                default_shelf_life_days=draft.default_shelf_life_days,
                owner_id=user_id,
                photo_id=draft.photo_id,
                protein_per_unit=draft.protein_per_unit,
            )
            self._custom[item.ingredient_id] = item
            return item

    def update_custom(self, ingredient_id: int, draft: IngredientDraft) -> Ingredient:
        with self._lock:
            item = replace(
                self._custom[ingredient_id],
                name_fa=draft.name_fa,
                name_en=draft.name_en,
                category=draft.category,
                unit=draft.unit,
                calories_per_unit=draft.calories_per_unit,
                protein_per_unit=draft.protein_per_unit,
                default_shelf_life_days=draft.default_shelf_life_days,
                photo_id=draft.photo_id,
            )
            self._custom[ingredient_id] = item
            return item

    def delete_custom(self, ingredient_id: int) -> bool:
        # The in-memory pantry and recipes keep their own copies, so nothing here can dangle.
        with self._lock:
            self._custom.pop(ingredient_id, None)
            self._conversions.pop(ingredient_id, None)
            return True

    def conversions(self, ingredient_id: int) -> dict[str, Decimal]:
        with self._lock:
            return dict(self._conversions.get(ingredient_id, {}))

    def set_conversion(self, ingredient_id: int, unit: str, factor: Decimal) -> None:
        with self._lock:
            self._conversions.setdefault(ingredient_id, {})[unit] = factor

    def remove_conversion(self, ingredient_id: int, unit: str) -> bool:
        with self._lock:
            return self._conversions.get(ingredient_id, {}).pop(unit, None) is not None

    # ---- admin panel: the shared catalog ---------------------------------------

    def add_shared(self, draft: IngredientDraft) -> Ingredient:
        with self._lock:
            self._next_id += 1
            item = Ingredient(
                ingredient_id=self._next_id,
                name_fa=draft.name_fa,
                name_en=draft.name_en,
                category=draft.category,
                unit=draft.unit,
                calories_per_unit=draft.calories_per_unit,
                default_shelf_life_days=draft.default_shelf_life_days,
                photo_id=draft.photo_id,
                protein_per_unit=draft.protein_per_unit,
            )
            self._shared[item.ingredient_id] = item
            return item

    def update_shared(self, ingredient_id: int, draft: IngredientDraft) -> Ingredient | None:
        with self._lock:
            if ingredient_id not in self._shared:
                return None
            item = replace(
                self._shared[ingredient_id],
                name_fa=draft.name_fa,
                name_en=draft.name_en,
                category=draft.category,
                unit=draft.unit,
                calories_per_unit=draft.calories_per_unit,
                protein_per_unit=draft.protein_per_unit,
                default_shelf_life_days=draft.default_shelf_life_days,
                photo_id=draft.photo_id,
            )
            self._shared[ingredient_id] = item
            return item
