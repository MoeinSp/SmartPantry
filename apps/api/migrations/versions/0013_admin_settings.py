"""Settings the admin panel changes at runtime (db/admin_settings.sql).

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-10
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file("admin_settings.sql")


def downgrade() -> None:
    op.execute("DROP SCHEMA admin CASCADE")
