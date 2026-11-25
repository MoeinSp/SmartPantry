"""Baseline: the physical schema as of v0.1 (db/schema.sql).

Revision ID: 0001
Revises:
Create Date: 2026-11-25

An existing database created from schema.sql by docker-entrypoint can be
adopted without re-running it:  alembic stamp 0001
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

_SCHEMAS = ("shopping", "recipes", "pantry", "media", "catalog", "identity")


def upgrade() -> None:
    run_sql_file("schema.sql")


def downgrade() -> None:
    for name in _SCHEMAS:
        op.execute(f"DROP SCHEMA IF EXISTS {name} CASCADE")
