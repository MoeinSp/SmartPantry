"""User preferences on the server, with a change ledger (db/prefs.sql).

Revision ID: 0008
Revises: 0007
Create Date: 2026-11-25
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file("prefs.sql")


def downgrade() -> None:
    op.execute("DROP TABLE identity.pref_changes")
    op.execute("DROP TABLE identity.user_prefs")
