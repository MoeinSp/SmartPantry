"""Self-updating prices: price sources, store price-list links, run log (db/price_sync.sql).

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-19
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file("price_sync.sql")


def downgrade() -> None:
    op.execute("DROP TABLE shopping.price_runs")
    op.execute("DROP TABLE shopping.price_feeds")
    op.execute("ALTER TABLE shopping.store_prices DROP COLUMN source")
