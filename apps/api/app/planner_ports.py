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
        """Suggested recipes first, topped up with the rest of the user's recipes.

        Suggestions leave out every recipe the pantry has nothing for, so a new
        user (empty pantry) had none and could not fill a week, and a nearly
        empty pantry repeated the same two or three recipes all week.
        """
        rows = list(self._service.suggest(user_id, limit))
        if len(rows) < limit:
            seen = {row.recipe_id for row in rows}
            rows += [row for row in self._service.list_recipes(None, user_id) if row.recipe_id not in seen][
                : limit - len(rows)
            ]
        return [
            RecipeBrief(
                recipe_id=row.recipe_id,
                title=row.title,
                servings=row.servings,
                minutes=row.prep_time_min + row.cook_time_min,
                tags=tuple(row.tags),
            )
            for row in rows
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
