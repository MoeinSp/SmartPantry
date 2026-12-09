"""Sign-in with a mobile number and an SMS code (db/phone_login.sql).

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-09
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file("phone_login.sql")


def downgrade() -> None:
    op.execute("DROP TABLE identity.phone_codes")
    # Phone-only accounts cannot survive without an email.
    op.execute("DELETE FROM identity.users WHERE email IS NULL")
    op.execute("ALTER TABLE identity.users DROP CONSTRAINT users_email_or_phone")
    op.execute("ALTER TABLE identity.users DROP COLUMN phone")
    op.execute("ALTER TABLE identity.users ALTER COLUMN email SET NOT NULL")
