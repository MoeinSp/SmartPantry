"""Admin flag on accounts (db/admin.sql).

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-10
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file("admin.sql")


def downgrade() -> None:
    op.execute("ALTER TABLE identity.users DROP COLUMN is_admin")
