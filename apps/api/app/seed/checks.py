from decimal import Decimal

from app.modules.catalog.contracts import CATEGORIES, UNITS
from app.modules.catalog.seed_data import BY_ID as INGREDIENTS_BY_ID
from app.modules.catalog.seed_data import INGREDIENTS
from app.modules.pantry.seed_data import DEMO_STOCKS
from app.modules.recipes.seed_data import RECIPES
from app.modules.shopping.seed_data import STORE_PRICES, STORES

DIFFICULTIES = frozenset({"easy", "medium", "hard"})
RECIPE_COUNT = 50


def validate_seed() -> None:
    ingredient_ids = [item.ingredient_id for item in INGREDIENTS]
    if len(ingredient_ids) != len(set(ingredient_ids)):
        raise ValueError("duplicate ingredient id")
    names = [item.name_fa for item in INGREDIENTS]
    if len(names) != len(set(names)):
        raise ValueError("duplicate ingredient name")
    for item in INGREDIENTS:
        if item.category not in CATEGORIES:
            raise ValueError(f"bad category for {item.name_fa}")
        if item.unit not in UNITS:
            raise ValueError(f"bad unit for {item.name_fa}")
        if item.calories_per_unit is not None and item.calories_per_unit < 0:
            raise ValueError(f"negative calories for {item.name_fa}")
        if item.default_shelf_life_days is not None and item.default_shelf_life_days < 0:
            raise ValueError(f"negative shelf life for {item.name_fa}")

    if len(RECIPES) != RECIPE_COUNT:
        raise ValueError(f"expected {RECIPE_COUNT} recipes, found {len(RECIPES)}")
    recipe_ids = [recipe.recipe_id for recipe in RECIPES]
    if recipe_ids != list(range(1, RECIPE_COUNT + 1)):
        raise ValueError("recipe ids must be 1..50")
    titles = [recipe.title for recipe in RECIPES]
    if len(titles) != len(set(titles)):
        raise ValueError("duplicate recipe title")
    for recipe in RECIPES:
        if recipe.prep_time_min < 0 or recipe.cook_time_min < 0:
            raise ValueError(f"negative time on {recipe.title}")
        if recipe.difficulty not in DIFFICULTIES:
            raise ValueError(f"bad difficulty on {recipe.title}")
        if not recipe.instructions.strip():
            raise ValueError(f"missing instructions on {recipe.title}")
        if not any(not line.is_optional for line in recipe.lines):
            raise ValueError(f"{recipe.title} has no required ingredient")
        seen: set[int] = set()
        for line in recipe.lines:
            if line.ingredient_id in seen:
                raise ValueError(f"duplicate ingredient on {recipe.title}")
            seen.add(line.ingredient_id)
            if line.ingredient_id not in INGREDIENTS_BY_ID:
                raise ValueError(f"unknown ingredient on {recipe.title}")
            if line.required_qty <= 0:
                raise ValueError(f"non-positive quantity on {recipe.title}")

    store_ids = [store.store_id for store in STORES]
    if len(store_ids) < 3 or len(store_ids) != len(set(store_ids)):
        raise ValueError("stores must be at least three unique rows")
    for store in STORES:
        if not (Decimal("-90") <= store.latitude <= Decimal("90")):
            raise ValueError(f"bad latitude for {store.name}")
        if not (Decimal("-180") <= store.longitude <= Decimal("180")):
            raise ValueError(f"bad longitude for {store.name}")
    seen_prices: set[tuple[int, int]] = set()
    for price in STORE_PRICES:
        key = (price.store_id, price.ingredient_id)
        if key in seen_prices:
            raise ValueError("duplicate store price")
        seen_prices.add(key)
        if price.store_id not in set(store_ids):
            raise ValueError("price for unknown store")
        if price.ingredient_id not in INGREDIENTS_BY_ID:
            raise ValueError("price for unknown ingredient")
        if price.unit_price < 0:
            raise ValueError("negative price")

    seen_stock: set[tuple[int, int]] = set()
    for user_id, ingredient_id, quantity, threshold in DEMO_STOCKS:
        if user_id != 1:
            raise ValueError("demo stock must belong to the demo user")
        if ingredient_id not in INGREDIENTS_BY_ID:
            raise ValueError("demo stock uses an unknown ingredient")
        if quantity < 0 or threshold < 0:
            raise ValueError("demo stock cannot be negative")
        key = (user_id, ingredient_id)
        if key in seen_stock:
            raise ValueError("duplicate demo stock")
        seen_stock.add(key)
