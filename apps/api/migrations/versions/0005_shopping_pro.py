"""Shopping and budget (db/shopping_pro.sql): several lists, notes and checked
lines, planned recipes, purchases with the price paid, and a monthly budget.

Revision ID: 0005
Revises: 0004
Create Date: 2026-11-25
"""

from alembic import op

from migrations.sql import run_sql_file

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

_OLD_LOW_STOCK_FN = """
CREATE OR REPLACE FUNCTION pantry.fn_open_low_stock_line()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_qty_needed NUMERIC(12, 3);
BEGIN
    IF NEW.quantity <= NEW.min_threshold AND OLD.quantity > OLD.min_threshold THEN
        v_qty_needed = CASE
            WHEN NEW.min_threshold > 0 THEN NEW.min_threshold * 2
            ELSE 1
        END;
        INSERT INTO shopping.items (user_id, ingredient_id, qty_needed, is_auto_generated)
        VALUES (NEW.user_id, NEW.ingredient_id, v_qty_needed, TRUE)
        ON CONFLICT (user_id, ingredient_id) WHERE is_bought = FALSE
        DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$;
"""


def upgrade() -> None:
    run_sql_file("shopping_pro.sql")


def downgrade() -> None:
    op.execute("DROP TABLE shopping.budgets")
    op.execute("DROP TABLE shopping.list_plans")
    # Before 0005 a user could hold one open line per ingredient: keep the oldest.
    op.execute(
        """
        DELETE FROM shopping.items AS i
        USING shopping.items AS older
        WHERE i.is_bought = FALSE AND older.is_bought = FALSE
          AND i.user_id = older.user_id AND i.ingredient_id = older.ingredient_id
          AND older.item_id < i.item_id
        """
    )
    op.execute("DROP INDEX shopping.items_list_idx")
    op.execute("DROP INDEX shopping.items_one_open_line_per_list_ingredient")
    op.execute(
        "CREATE UNIQUE INDEX items_one_open_line_per_ingredient "
        "ON shopping.items (user_id, ingredient_id) WHERE is_bought = FALSE"
    )
    op.execute(
        "ALTER TABLE shopping.items DROP COLUMN purchase_id, DROP COLUMN bought_at, "
        "DROP COLUMN checked, DROP COLUMN note, DROP COLUMN list_id"
    )
    op.execute("DROP TABLE shopping.purchase_items")
    op.execute("DROP TABLE shopping.purchases")
    op.execute("DROP TABLE shopping.lists")
    op.execute(_OLD_LOW_STOCK_FN)
