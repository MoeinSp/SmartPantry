import re
from pathlib import Path

from app.modules.registry import MODULES

_DB = Path(__file__).resolve().parents[1] / "db"
# Schema files in migration order; seed.sql holds data only.
_SCHEMA_FILES = ("schema.sql", "pantry_pro.sql", "recipes_pro.sql", "shopping_pro.sql", "planner.sql", "household.sql")


def _sql() -> str:
    return "\n".join((_DB / name).read_text(encoding="utf-8") for name in _SCHEMA_FILES)


def test_every_owned_table_is_created() -> None:
    sql = _sql()
    for module in MODULES:
        for table in module.owns:
            assert f"CREATE TABLE {table} " in sql


def test_vision_owns_no_tables() -> None:
    vision = next(module for module in MODULES if module.name == "vision")
    assert vision.owns == ()


def test_quantities_and_prices_are_exact() -> None:
    sql = _sql()
    assert "NUMERIC(12, 3)" in sql
    assert "unit_price NUMERIC(12, 2)" in sql
    assert re.search(r"\bFLOAT\b", sql) is None
    assert "GREATEST(0" not in sql


def test_stock_cannot_go_negative_silently() -> None:
    sql = _sql()
    assert "CHECK (quantity >= 0)" in sql
    assert "insufficient stock for ingredient" in sql
    assert "UNIQUE (user_id, ingredient_id)" in sql


def test_low_stock_line_is_not_stacked() -> None:
    sql = _sql()
    assert "OLD.quantity > OLD.min_threshold" in sql
    assert "ON CONFLICT (user_id, ingredient_id) WHERE is_bought = FALSE" in sql
    assert "DO NOTHING" in sql


def test_coverage_view_keeps_missing_ingredients() -> None:
    sql = _sql()
    assert "CREATE OR REPLACE VIEW recipes.vw_recipe_pantry_coverage" in sql
    assert "LEFT JOIN pantry.stocks" in sql
    assert "shopping.fn_lowest_baskets" in sql


def test_batches_cannot_hold_nothing_and_waste_removes_stock() -> None:
    sql = _sql()
    assert "quantity NUMERIC(12, 3) NOT NULL CHECK (quantity > 0)" in sql
    assert "(reason::text = 'WASTE' AND delta_qty < 0)" in sql
