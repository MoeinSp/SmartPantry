"""Indexes on foreign keys that had none (db/fk_indexes.sql).

Revision ID: 0010
Revises: 0009
Create Date: 2026-11-26
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

_INDEXES = [
    "pantry.barcodes_ingredient_idx",
    "pantry.batches_ingredient_idx",
    "pantry.stocks_ingredient_idx",
    "pantry.inventory_transactions_ingredient_idx",
    "pantry.inventory_transactions_recipe_idx",
    "planner.meal_entries_recipe_idx",
    "recipes.cook_event_items_ingredient_idx",
    "recipes.cook_events_recipe_idx",
    "recipes.recipe_user_meta_recipe_idx",
    "shopping.items_ingredient_idx",
    "shopping.list_plans_recipe_idx",
    "shopping.purchases_list_idx",
    "shopping.purchases_store_idx",
]


def upgrade() -> None:
    run_sql_file("fk_indexes.sql")


def downgrade() -> None:
    for name in _INDEXES:
        op.execute(f"DROP INDEX IF EXISTS {name}")
