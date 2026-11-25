from pathlib import Path

from app.seed.checks import RECIPE_COUNT, validate_seed
from app.seed.render import render_seed_sql


def test_seed_rules_hold() -> None:
    validate_seed()


def test_seed_sql_matches_the_canonical_data() -> None:
    path = Path(__file__).resolve().parents[1] / "db" / "seed.sql"
    assert path.read_text(encoding="utf-8") == render_seed_sql()


def test_there_are_fifty_recipes() -> None:
    from app.modules.recipes.seed_data import RECIPES

    assert len(RECIPES) == RECIPE_COUNT
