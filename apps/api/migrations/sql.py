from pathlib import Path

from alembic import op

DB_DIR = Path(__file__).resolve().parents[1] / "db"


def run_sql_file(name: str) -> None:
    """Run a multi-statement SQL file through the raw psycopg connection.

    The files contain $$-quoted function bodies, so they must not be split on
    semicolons; psycopg sends the whole script in one simple-query call.
    """
    sql = (DB_DIR / name).read_text(encoding="utf-8")
    raw = op.get_bind().connection.driver_connection
    raw.execute(sql)
