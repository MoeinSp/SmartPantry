"""Households, members with roles, and invite codes (db/household.sql).

Revision ID: 0007
Revises: 0006
Create Date: 2026-11-25
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file("household.sql")


def downgrade() -> None:
    op.execute("DROP TABLE household.invites")
    op.execute("DROP TABLE household.members")
    op.execute("DROP TABLE household.households")
    op.execute("DROP SCHEMA household")
