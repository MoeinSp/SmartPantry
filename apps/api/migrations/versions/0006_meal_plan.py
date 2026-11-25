"""Weekly meal plan (db/planner.sql).

Revision ID: 0006
Revises: 0005
Create Date: 2026-11-25
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file("planner.sql")


def downgrade() -> None:
    op.execute("DROP TABLE planner.meal_entries")
    op.execute("DROP SCHEMA planner")
