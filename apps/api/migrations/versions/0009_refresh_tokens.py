"""Refresh tokens with rotation and reuse detection (db/refresh_tokens.sql).

Revision ID: 0009
Revises: 0008
Create Date: 2026-11-26
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file("refresh_tokens.sql")


def downgrade() -> None:
    op.execute("DROP TABLE identity.refresh_tokens")
