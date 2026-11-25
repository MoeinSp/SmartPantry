"""Recipes and catalog (db/recipes_pro.sql): custom ingredients, unit
conversions, personal recipes, favorites/ratings and undoable cooks.

Revision ID: 0004
Revises: 0003
Create Date: 2026-11-25
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

_CUSTOM = "SELECT ingredient_id FROM catalog.ingredients WHERE owner_id IS NOT NULL"


def upgrade() -> None:
    run_sql_file("recipes_pro.sql")


def downgrade() -> None:
    op.execute("DROP TABLE recipes.cook_event_items")
    op.execute("DROP TABLE recipes.cook_events")
    op.execute("DROP TABLE recipes.recipe_user_meta")
    op.execute("DROP TABLE recipes.recipe_tags")
    op.execute("DROP TABLE recipes.recipe_steps")
    op.execute("ALTER TABLE recipes.recipes DROP COLUMN created_at, DROP COLUMN photo_id, DROP COLUMN servings")
    op.execute("DROP TABLE catalog.unit_conversions")
    # Custom ingredients cannot exist before 0004: remove them and every row that uses them.
    for table in (
        "pantry.inventory_transactions",
        "pantry.batches",
        "pantry.stocks",
        "pantry.barcodes",
        "shopping.items",
        "shopping.store_prices",
        "recipes.recipe_ingredients",
    ):
        op.execute(f"DELETE FROM {table} WHERE ingredient_id IN ({_CUSTOM})")
    op.execute("DELETE FROM catalog.ingredients WHERE owner_id IS NOT NULL")
    op.execute("DROP INDEX catalog.ingredients_owner_name_idx")
    op.execute(
        "ALTER TABLE catalog.ingredients DROP COLUMN protein_per_unit, DROP COLUMN photo_id, DROP COLUMN owner_id"
    )
    op.execute("ALTER TABLE catalog.ingredients ADD CONSTRAINT ingredients_name_fa_key UNIQUE (name_fa)")
