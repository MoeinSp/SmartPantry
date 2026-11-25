from app.modules.recipes.contracts import Recipe
from app.modules.recipes.seed_data import BY_ID, RECIPES


class MemoryRecipeBook:
    def list_recipes(self, max_cook_time_min: int | None = None) -> list[Recipe]:
        rows = RECIPES
        if max_cook_time_min is not None:
            rows = tuple(recipe for recipe in rows if recipe.cook_time_min <= max_cook_time_min)
        return sorted(rows, key=lambda recipe: (recipe.title, recipe.recipe_id))

    def get_recipe(self, recipe_id: int) -> Recipe | None:
        return BY_ID.get(recipe_id)
