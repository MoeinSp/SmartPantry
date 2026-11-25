"""Adapters the composition root hands to shopping, so the shopping module can
read recipes and stock, and send bought goods to the pantry, without importing
either module. Only the composition root imports this file."""

from decimal import Decimal

from app.modules.pantry.service import ItemIn, PantryService
from app.modules.recipes.contracts import RecipeBook
from app.modules.shopping.contracts import PlannedRecipe, Received, StockLevel


class RecipeBookSource:
    def __init__(self, book: RecipeBook) -> None:
        self._book = book

    def planned_recipe(self, recipe_id: int) -> PlannedRecipe | None:
        recipe = self._book.get_recipe(recipe_id)
        if recipe is None:
            return None
        return PlannedRecipe(
            recipe_id=recipe.recipe_id,
            title=recipe.title,
            servings=recipe.servings,
            owner_id=recipe.owner_id,
            lines=tuple((line.ingredient_id, line.required_qty, line.is_optional) for line in recipe.lines),
        )


class PantryReceiver:
    def __init__(self, pantry: PantryService) -> None:
        self._pantry = pantry

    def levels(self, user_id: int) -> list[StockLevel]:
        return [
            StockLevel(row.ingredient_id, Decimal(row.quantity), Decimal(row.min_threshold))
            for row in self._pantry.list_stocks(user_id)
        ]

    def receive(self, user_id: int, items: list[Received]) -> None:
        self._pantry.restock(
            user_id,
            None,
            "RECEIPT",
            [
                ItemIn(
                    ingredient_id=item.ingredient_id,
                    qty=format(item.qty, "f"),
                    location_id=item.location_id,
                    purchased_on=item.purchased_on,
                    expires_on=item.expires_on,
                )
                for item in items
            ],
            note="خرید از لیست",
        )
