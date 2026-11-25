"""Pantry Pro (db/pantry_pro.sql): locations, batches, barcodes and waste.

Revision ID: 0003
Revises: 0002
Create Date: 2026-11-25
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run_sql_file("pantry_pro.sql")


def downgrade() -> None:
    # Postgres cannot drop an enum value; WASTE rows are turned into MANUAL corrections.
    op.execute("UPDATE pantry.inventory_transactions SET reason = 'MANUAL' WHERE reason::text = 'WASTE'")
    op.execute("ALTER TABLE pantry.inventory_transactions DROP CONSTRAINT inventory_transactions_sign_matches_reason")
    op.execute(
        """
        ALTER TABLE pantry.inventory_transactions
            ADD CONSTRAINT inventory_transactions_sign_matches_reason CHECK (
                (reason = 'PHOTO_COOK' AND delta_qty < 0)
                OR (reason IN ('RESTOCK_PHOTO', 'RECEIPT') AND delta_qty > 0)
                OR reason = 'MANUAL'
            )
        """
    )
    op.execute("ALTER TABLE pantry.inventory_transactions DROP COLUMN note, DROP COLUMN batch_id")
    op.execute("DROP TABLE pantry.barcodes")
    op.execute("DROP TABLE pantry.batches")
    op.execute("DROP TABLE pantry.locations")
