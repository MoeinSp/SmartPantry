"""Read-only usage figures for the admin dashboard.

The one place admin reads other modules' tables directly: a handful of counts,
never a write, so no module has to grow a method only the dashboard uses."""

from contextlib import AbstractContextManager

import psycopg

from app.shared.db import connect

_KEYS = (
    "active_week",
    "households",
    "stock_batches",
    "purchases_month",
    "cooks_month",
    "custom_recipes",
    "custom_ingredients",
)


class PostgresUsageReport:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def usage(self) -> dict[str, int]:
        query = """
            SELECT
                (SELECT count(DISTINCT user_id) FROM identity.refresh_tokens
                  WHERE created_at >= now() - interval '7 days') AS active_week,
                (SELECT count(*) FROM household.households) AS households,
                (SELECT count(*) FROM pantry.batches) AS stock_batches,
                (SELECT count(*) FROM shopping.purchases
                  WHERE created_at >= now() - interval '30 days') AS purchases_month,
                (SELECT count(*) FROM recipes.cook_events
                  WHERE cooked_at >= now() - interval '30 days' AND undone_at IS NULL) AS cooks_month,
                (SELECT count(*) FROM recipes.recipes WHERE is_custom) AS custom_recipes,
                (SELECT count(*) FROM catalog.ingredients WHERE owner_id IS NOT NULL) AS custom_ingredients
        """
        with self._connect() as conn:
            row = conn.execute(query).fetchone()
        return {key: int(row[key] or 0) for key in _KEYS}

    def system(self) -> dict[str, object]:
        query = """
            SELECT
                pg_database_size(current_database()) AS db_bytes,
                (SELECT version_num FROM alembic_version LIMIT 1) AS migration,
                (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()) AS connections,
                (SELECT count(*) FROM identity.phone_codes WHERE sent_at >= now() - interval '1 day') AS sms_day,
                (SELECT count(*) FROM identity.users WHERE phone IS NOT NULL) AS phone_users,
                current_setting('server_version') AS postgres
        """
        with self._connect() as conn:
            row = conn.execute(query).fetchone()
        return {
            "database": "ok",
            "db_bytes": int(row["db_bytes"] or 0),
            "migration": row["migration"],
            "connections": int(row["connections"] or 0),
            "sms_day": int(row["sms_day"] or 0),
            "phone_users": int(row["phone_users"] or 0),
            "postgres": row["postgres"],
        }

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


class MemoryUsageReport:
    """The in-memory setup keeps no cross-module counts worth showing."""

    def usage(self) -> dict[str, int]:
        return dict.fromkeys(_KEYS, 0)

    def system(self) -> dict[str, object]:
        return {"database": "memory", "db_bytes": 0, "migration": None, "connections": 0, "sms_day": 0, "phone_users": 0, "postgres": None}
