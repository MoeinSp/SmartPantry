from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory

API_ROOT = Path(__file__).resolve().parents[1]


def _scripts() -> ScriptDirectory:
    return ScriptDirectory.from_config(Config(str(API_ROOT / "alembic.ini")))


def test_migrations_form_one_linear_chain() -> None:
    scripts = _scripts()
    assert scripts.get_heads() == ["0009"]
    assert [rev.revision for rev in scripts.walk_revisions()] == ["0009", "0008", "0007", "0006", "0005", "0004", "0003", "0002", "0001"]


def test_every_migration_can_downgrade() -> None:
    for rev in _scripts().walk_revisions():
        assert hasattr(rev.module, "downgrade"), rev.revision


def test_baseline_runs_the_schema_file() -> None:
    # Guards against the baseline silently drifting from db/schema.sql.
    source = (API_ROOT / "migrations" / "versions" / "0001_baseline_schema.py").read_text(encoding="utf-8")
    assert 'run_sql_file("schema.sql")' in source
    assert (API_ROOT / "db" / "schema.sql").exists()
