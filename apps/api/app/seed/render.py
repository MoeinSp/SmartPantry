"""Render db/seed.sql from the canonical Python seed."""

from decimal import Decimal
from pathlib import Path

from app.modules.catalog.seed_data import INGREDIENTS
from app.modules.identity.seed_data import DEMO_EMAIL, DEMO_NAME, DEMO_PASSWORD_HASH, DEMO_USER_ID
from app.modules.pantry.seed_data import DEMO_STOCKS
from app.modules.recipes.seed_data import RECIPES
from app.modules.shopping.seed_data import STORE_PRICES, STORES
from app.seed.checks import validate_seed

_SEED_PATH = Path(__file__).resolve().parents[2] / "db" / "seed.sql"


def render_seed_sql() -> str:
    validate_seed()
    parts = [
        "-- Generated from the Python seed. Do not edit by hand.",
        "-- Prices are sample toman amounts per catalog unit, not a live crawl.",
        _insert(
            "identity.users",
            ("user_id", "email", "password_hash", "display_name"),
            [(DEMO_USER_ID, DEMO_EMAIL, DEMO_PASSWORD_HASH, DEMO_NAME)],
            override_identity=True,
        ),
        _setval("identity.users", "user_id"),
        _insert(
            "catalog.ingredients",
            (
                "ingredient_id",
                "name_fa",
                "name_en",
                "category",
                "unit",
                "calories_per_unit",
                "default_shelf_life_days",
            ),
            [
                (
                    item.ingredient_id,
                    item.name_fa,
                    item.name_en,
                    _enum(item.category, "catalog.ingredient_category"),
                    _enum(item.unit, "catalog.unit_code"),
                    item.calories_per_unit,
                    item.default_shelf_life_days,
                )
                for item in INGREDIENTS
            ],
            override_identity=True,
        ),
        _setval("catalog.ingredients", "ingredient_id"),
        _insert(
            "pantry.stocks",
            ("user_id", "ingredient_id", "quantity", "min_threshold"),
            [
                (user_id, ingredient_id, quantity, threshold)
                for user_id, ingredient_id, quantity, threshold in DEMO_STOCKS
            ],
            override_identity=False,
        ),
        _insert(
            "recipes.recipes",
            (
                "recipe_id",
                "title",
                "prep_time_min",
                "cook_time_min",
                "is_custom",
                "difficulty",
                "instructions",
            ),
            [
                (
                    recipe.recipe_id,
                    recipe.title,
                    recipe.prep_time_min,
                    recipe.cook_time_min,
                    False,
                    _enum(recipe.difficulty, "recipes.difficulty_level"),
                    recipe.instructions,
                )
                for recipe in RECIPES
            ],
            override_identity=True,
        ),
        _setval("recipes.recipes", "recipe_id"),
        _insert(
            "recipes.recipe_ingredients",
            ("recipe_id", "ingredient_id", "required_qty", "is_optional"),
            [
                (recipe.recipe_id, line.ingredient_id, line.required_qty, line.is_optional)
                for recipe in RECIPES
                for line in recipe.lines
            ],
            override_identity=False,
        ),
        _insert(
            "shopping.stores",
            ("store_id", "name", "chain_brand", "latitude", "longitude"),
            [
                (store.store_id, store.name, store.chain_brand, store.latitude, store.longitude)
                for store in STORES
            ],
            override_identity=True,
        ),
        _setval("shopping.stores", "store_id"),
        _insert(
            "shopping.store_prices",
            ("store_id", "ingredient_id", "unit_price"),
            [(price.store_id, price.ingredient_id, price.unit_price) for price in STORE_PRICES],
            override_identity=False,
        ),
    ]
    return "\n".join(parts) + "\n"


def _insert(
    table: str,
    columns: tuple[str, ...],
    rows: list[tuple],
    *,
    override_identity: bool,
) -> str:
    column_list = ", ".join(columns)
    override = " OVERRIDING SYSTEM VALUE" if override_identity else ""
    values = ",\n    ".join("(" + ", ".join(_literal(value) for value in row) + ")" for row in rows)
    return f"INSERT INTO {table} ({column_list}){override} VALUES\n    {values};"


def _setval(table: str, column: str) -> str:
    return (
        "SELECT setval(pg_get_serial_sequence("
        f"'{table}', '{column}'), (SELECT MAX({column}) FROM {table}));"
    )


def _enum(value: str, type_name: str) -> str:
    return f"{_literal(value)}::{type_name}"


def _literal(value: object) -> str:
    if isinstance(value, str) and value.startswith("'") and "::" in value:
        return value
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, int):
        return str(value)
    if not isinstance(value, str):
        raise TypeError(f"unsupported SQL value {value!r}")
    return "'" + value.replace("'", "''") + "'"


def main() -> None:
    _SEED_PATH.write_text(render_seed_sql(), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
