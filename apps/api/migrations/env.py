"""Alembic environment.

Migrations are hand-written SQL (the schema uses PostgreSQL schemas, enums,
triggers and functions that an ORM autogenerate would not model), so there is
no target_metadata.
"""

from alembic import context
from sqlalchemy import create_engine, pool

from app.shared.config import get_settings


def _url() -> str:
    url = context.config.get_main_option("sqlalchemy.url") or get_settings().database_url
    # The app uses psycopg 3; tell SQLAlchemy to use the same driver.
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


def run_offline() -> None:
    context.configure(url=_url(), literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_online() -> None:
    engine = create_engine(_url(), poolclass=pool.NullPool)
    with engine.connect() as connection:
        context.configure(connection=connection, transaction_per_migration=True)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_offline()
else:
    run_online()
