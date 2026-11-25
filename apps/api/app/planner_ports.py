"""Adapters the composition root hands to the planner, so it can read recipes
and fill a shopping list without importing either module. Only the
composition root imports this file."""

from app.modules.planner.contracts import RecipeBrief, SentToShopping
from app.modules.recipes.contracts import RecipeBook
from app.modules.recipes.service import RecipeService
from app.modules.shopping.schemas import ListIn, PlanIn
from app.modules.shopping.service import ShoppingService


class PlannerRecipes:
    def __init__(self, book: RecipeBook, service: RecipeService) -> None:
        self._book = book
        self._service = service

    def recipe(self, user_id: int, recipe_id: int) -> RecipeBrief | None:
        recipe = self._book.get_recipe(recipe_id)
        if recipe is None or recipe.owner_id not in (None, user_id):
            return None
        return RecipeBrief(
            recipe_id=recipe.recipe_id,
            title=recipe.title,
            servings=recipe.servings,
            minutes=recipe.prep_time_min + recipe.cook_time_min,
            tags=tuple(recipe.tags),
        )

    def suggestions(self, user_id: int, limit: int) -> list[RecipeBrief]:
        return [
            RecipeBrief(
                recipe_id=row.recipe_id,
                title=row.title,
                servings=row.servings,
                minutes=row.prep_time_min + row.cook_time_min,
                tags=tuple(row.tags),
            )
            for row in self._service.suggest(user_id, limit)
        ]


class PlannerShopping:
    def __init__(self, shopping: ShoppingService) -> None:
        self._shopping = shopping

    def send(self, user_id: int, list_name: str, kind: str, plans: list[tuple[int, int]]) -> SentToShopping:
        made = self._shopping.create_list(user_id, ListIn(name=list_name, kind=kind))
        for recipe_id, servings in plans:
            self._shopping.plan_recipe(user_id, made.list_id, PlanIn(recipe_id=recipe_id, servings=servings))
        filled = self._shopping.fill(user_id, made.list_id)
        return SentToShopping(list_id=made.list_id, list_name=made.name, added=filled.added)
