"""Bring the database to the latest migration, adopting pre-Alembic databases.

Databases created before Phase 1 were built by docker-entrypoint from
db/schema.sql + db/seed.sql and have no alembic_version table. Running
`alembic upgrade head` on them would re-run the baseline and fail, so such a
database is stamped at 0002 (schema + seed) first, then upgraded.
"""

from pathlib import Path

import psycopg
from alembic import command
from alembic.config import Config

from app.shared.config import get_settings

API_ROOT = Path(__file__).resolve().parents[1]


def _state(url: str) -> tuple[bool, bool]:
    with psycopg.connect(url, connect_timeout=5) as conn:
        has_version = conn.execute("SELECT to_regclass('public.alembic_version') IS NOT NULL").fetchone()[0]
        has_schema = conn.execute("SELECT to_regclass('identity.users') IS NOT NULL").fetchone()[0]
    return bool(has_version), bool(has_schema)


def main() -> None:
    url = get_settings().database_url
    config = Config(str(API_ROOT / "alembic.ini"))
    has_version, has_schema = _state(url)
    if has_schema and not has_version:
        print("migrate: adopting a pre-Alembic database at 0002")
        command.stamp(config, "0002")
    command.upgrade(config, "head")


if __name__ == "__main__":
    main()
