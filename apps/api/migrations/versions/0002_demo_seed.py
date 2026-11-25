"""Demo seed data (db/seed.sql): demo user, catalog, recipes, stores, prices.

Revision ID: 0002
Revises: 0001
Create Date: 2026-11-25

Production databases that must stay empty can stop at 0001:  alembic upgrade 0001
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

_TABLES = (
    "shopping.store_prices",
    "shopping.stores",
    "shopping.items",
    "pantry.inventory_transactions",
    "pantry.stocks",
    "recipes.recipe_ingredients",
    "recipes.recipes",
    "media.photos",
    "catalog.ingredients",
    "identity.users",
)


def upgrade() -> None:
    run_sql_file("seed.sql")


def downgrade() -> None:
    op.execute("TRUNCATE " + ", ".join(_TABLES) + " RESTART IDENTITY CASCADE")
