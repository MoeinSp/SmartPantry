from app.modules.catalog.contracts import Ingredient
from app.modules.catalog.seed_data import BY_ID, INGREDIENTS


class MemoryIngredientCatalog:
    def list_ingredients(self, category: str | None = None) -> list[Ingredient]:
        rows = INGREDIENTS
        if category is not None:
            rows = tuple(item for item in rows if item.category == category)
        return sorted(rows, key=lambda item: (item.name_fa, item.ingredient_id))

    def get_ingredient(self, ingredient_id: int) -> Ingredient | None:
        return BY_ID.get(ingredient_id)

    def get_ingredients(self, ingredient_ids: list[int]) -> dict[int, Ingredient]:
        return {item_id: BY_ID[item_id] for item_id in ingredient_ids if item_id in BY_ID}
