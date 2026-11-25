from decimal import Decimal, ROUND_HALF_UP

from pydantic import BaseModel

from app.modules.catalog.contracts import IngredientCatalog
from app.modules.pantry.ledger import PantryLedger
from app.modules.recipes.contracts import Recipe, RecipeBook
from app.shared.errors import NotFoundError
from app.shared.numbers import exact_number


class RecipeSummaryOut(BaseModel):
    recipe_id: int
    title: str
    prep_time_min: int
    cook_time_min: int
    difficulty: str
    match_percentage: str
    available_items: int
    total_needed: int


class RecipeItemOut(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    required_qty: str
    on_hand_qty: str
    is_optional: bool


class RecipeOut(RecipeSummaryOut):
    instructions: str
    items: list[RecipeItemOut]


class RecipeService:
    def __init__(self, recipes: RecipeBook, catalog: IngredientCatalog, ledger: PantryLedger) -> None:
        self._recipes = recipes
        self._catalog = catalog
        self._ledger = ledger

    def list_recipes(self, max_cook_time_min: int | None, user_id: int) -> list[RecipeSummaryOut]:
        recipes = self._recipes.list_recipes(max_cook_time_min)
        quantities = self._quantities(user_id)
        summaries = [self._summary(recipe, quantities) for recipe in recipes]
        summaries.sort(key=lambda item: (-Decimal(item.match_percentage), item.title))
        return summaries

    def get_recipe(self, recipe_id: int, user_id: int) -> RecipeOut:
        recipe = self._recipes.get_recipe(recipe_id)
        if recipe is None:
            raise NotFoundError("recipe not found")
        return self._detail(recipe, self._quantities(user_id))

    def _summary(self, recipe: Recipe, quantities: dict[int, Decimal]) -> RecipeSummaryOut:
        available, total, percentage = _coverage(recipe, quantities)
        return RecipeSummaryOut(
            recipe_id=recipe.recipe_id,
            title=recipe.title,
            prep_time_min=recipe.prep_time_min,
            cook_time_min=recipe.cook_time_min,
            difficulty=recipe.difficulty,
            match_percentage=exact_number(percentage) or "0",
            available_items=available,
            total_needed=total,
        )

    def _detail(self, recipe: Recipe, quantities: dict[int, Decimal]) -> RecipeOut:
        summary = self._summary(recipe, quantities)
        ingredients = self._catalog.get_ingredients([line.ingredient_id for line in recipe.lines])
        items: list[RecipeItemOut] = []
        for line in recipe.lines:
            ingredient = ingredients.get(line.ingredient_id)
            if ingredient is None:
                raise NotFoundError("recipe ingredient is missing from the catalog")
            items.append(
                RecipeItemOut(
                    ingredient_id=ingredient.ingredient_id,
                    name_fa=ingredient.name_fa,
                    unit=ingredient.unit,
                    required_qty=exact_number(line.required_qty) or "0",
                    on_hand_qty=exact_number(quantities.get(line.ingredient_id, Decimal(0))) or "0",
                    is_optional=line.is_optional,
                )
            )
        return RecipeOut(
            **summary.model_dump(),
            instructions=recipe.instructions,
            items=items,
        )

    def _quantities(self, user_id: int) -> dict[int, Decimal]:
        return {row.ingredient_id: row.quantity for row in self._ledger.list_stocks(user_id)}


def _coverage(recipe: Recipe, quantities: dict[int, Decimal]) -> tuple[int, int, Decimal]:
    required = [line for line in recipe.lines if not line.is_optional]
    total = len(required)
    if total == 0:
        return 0, 0, Decimal("0")
    available = sum(
        1
        for line in required
        if quantities.get(line.ingredient_id, Decimal("0")) >= line.required_qty
    )
    percentage = (Decimal(available) / Decimal(total) * Decimal(100)).quantize(
        Decimal("0.1"),
        rounding=ROUND_HALF_UP,
    )
    return available, total, percentage
