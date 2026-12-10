from contextlib import AbstractContextManager
from datetime import datetime

import psycopg

from app.modules.pantry.ledger import Intake
from app.modules.recipes.contracts import CookEvent, Recipe, RecipeDraft, RecipeLine, RecipeMeta, Step
from app.shared.db import connect

_COLUMNS = """
    recipe_id, title, prep_time_min, cook_time_min, difficulty::text AS difficulty, instructions,
    servings, photo_id, author_id, is_custom
"""


class PostgresRecipeBook:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    # ---- recipes -----------------------------------------------------------

    def list_recipes(self, max_cook_time_min: int | None = None, user_id: int | None = None) -> list[Recipe]:
        query = f"""
            SELECT {_COLUMNS}
            FROM recipes.recipes
            WHERE (%(max_cook_time_min)s::int IS NULL OR cook_time_min <= %(max_cook_time_min)s)
              AND (NOT is_custom OR author_id = %(user_id)s)
            ORDER BY title, recipe_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"max_cook_time_min": max_cook_time_min, "user_id": user_id}).fetchall()
            return _hydrate(conn, rows)

    def get_recipe(self, recipe_id: int) -> Recipe | None:
        with self._connect() as conn:
            return _one(conn, recipe_id)

    def add_recipe(self, user_id: int, draft: RecipeDraft) -> Recipe:
        query = """
            INSERT INTO recipes.recipes
                (author_id, title, prep_time_min, cook_time_min, is_custom, difficulty, instructions, servings, photo_id)
            VALUES (%(author_id)s, %(title)s, %(prep)s, %(cook)s, TRUE,
                    %(difficulty)s::recipes.difficulty_level, %(instructions)s, %(servings)s, %(photo_id)s)
            RETURNING recipe_id
        """
        with self._connect() as conn:
            recipe_id = conn.execute(query, {**_params(draft), "author_id": user_id}).fetchone()["recipe_id"]
            _write_children(conn, recipe_id, draft)
            return _one(conn, recipe_id)

    def update_recipe(self, recipe_id: int, draft: RecipeDraft) -> Recipe:
        query = """
            UPDATE recipes.recipes
            SET title = %(title)s, prep_time_min = %(prep)s, cook_time_min = %(cook)s,
                difficulty = %(difficulty)s::recipes.difficulty_level, instructions = %(instructions)s,
                servings = %(servings)s, photo_id = %(photo_id)s
            WHERE recipe_id = %(recipe_id)s AND is_custom
        """
        with self._connect() as conn:
            conn.execute(query, {**_params(draft), "recipe_id": recipe_id})
            for table in ("recipe_ingredients", "recipe_steps", "recipe_tags"):
                conn.execute(f"DELETE FROM recipes.{table} WHERE recipe_id = %(id)s", {"id": recipe_id})
            _write_children(conn, recipe_id, draft)
            return _one(conn, recipe_id)

    def delete_recipe(self, recipe_id: int) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM recipes.recipes WHERE recipe_id = %(id)s AND is_custom", {"id": recipe_id})

    # ---- the shared recipe book (admin panel) ----------------------------------

    def add_shared(self, draft: RecipeDraft) -> Recipe:
        query = """
            INSERT INTO recipes.recipes
                (author_id, title, prep_time_min, cook_time_min, is_custom, difficulty, instructions, servings, photo_id)
            VALUES (NULL, %(title)s, %(prep)s, %(cook)s, FALSE,
                    %(difficulty)s::recipes.difficulty_level, %(instructions)s, %(servings)s, %(photo_id)s)
            RETURNING recipe_id
        """
        with self._connect() as conn:
            recipe_id = conn.execute(query, _params(draft)).fetchone()["recipe_id"]
            _write_children(conn, recipe_id, draft)
            return _one(conn, recipe_id)

    def update_shared(self, recipe_id: int, draft: RecipeDraft) -> Recipe | None:
        query = """
            UPDATE recipes.recipes
            SET title = %(title)s, prep_time_min = %(prep)s, cook_time_min = %(cook)s,
                difficulty = %(difficulty)s::recipes.difficulty_level, instructions = %(instructions)s,
                servings = %(servings)s, photo_id = %(photo_id)s
            WHERE recipe_id = %(recipe_id)s AND NOT is_custom
            RETURNING recipe_id
        """
        with self._connect() as conn:
            if conn.execute(query, {**_params(draft), "recipe_id": recipe_id}).fetchone() is None:
                return None
            for table in ("recipe_ingredients", "recipe_steps", "recipe_tags"):
                conn.execute(f"DELETE FROM recipes.{table} WHERE recipe_id = %(id)s", {"id": recipe_id})
            _write_children(conn, recipe_id, draft)
            return _one(conn, recipe_id)

    def delete_shared(self, recipe_id: int) -> bool:
        """Users' meta, plans and planned lists for it go too; cooks and ledger rows keep a null recipe."""
        with self._connect() as conn:
            row = conn.execute(
                "DELETE FROM recipes.recipes WHERE recipe_id = %(id)s AND NOT is_custom RETURNING recipe_id",
                {"id": recipe_id},
            ).fetchone()
        return row is not None

    # ---- favorites, ratings and notes ---------------------------------------

    def meta_for(self, user_id: int, recipe_ids: list[int]) -> dict[int, RecipeMeta]:
        if not recipe_ids:
            return {}
        query = """
            SELECT recipe_id, is_favorite, rating, note
            FROM recipes.recipe_user_meta
            WHERE user_id = %(user_id)s AND recipe_id = ANY(%(ids)s)
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"user_id": user_id, "ids": recipe_ids}).fetchall()
        return {row["recipe_id"]: RecipeMeta(row["is_favorite"], row["rating"], row["note"]) for row in rows}

    def set_meta(self, user_id: int, recipe_id: int, meta: RecipeMeta) -> None:
        query = """
            INSERT INTO recipes.recipe_user_meta (user_id, recipe_id, is_favorite, rating, note)
            VALUES (%(user_id)s, %(recipe_id)s, %(fav)s, %(rating)s, %(note)s)
            ON CONFLICT (user_id, recipe_id)
            DO UPDATE SET is_favorite = EXCLUDED.is_favorite, rating = EXCLUDED.rating, note = EXCLUDED.note
        """
        with self._connect() as conn:
            conn.execute(
                query,
                {"user_id": user_id, "recipe_id": recipe_id, "fav": meta.is_favorite, "rating": meta.rating, "note": meta.note},
            )

    # ---- cooks -------------------------------------------------------------

    def add_cook(self, user_id: int, recipe_id: int, servings: int, items: tuple[Intake, ...]) -> CookEvent:
        with self._connect() as conn:
            row = conn.execute(
                """
                INSERT INTO recipes.cook_events (user_id, recipe_id, servings)
                VALUES (%(user_id)s, %(recipe_id)s, %(servings)s)
                RETURNING event_id
                """,
                {"user_id": user_id, "recipe_id": recipe_id, "servings": servings},
            ).fetchone()
            with conn.cursor() as cur:
                cur.executemany(
                    """
                    INSERT INTO recipes.cook_event_items
                        (event_id, line_no, ingredient_id, qty, location_id, purchased_on, expires_on)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    """,
                    [
                        (row["event_id"], no, item.ingredient_id, item.qty, item.location_id, item.purchased_on, item.expires_on)
                        for no, item in enumerate(items, start=1)
                    ],
                )
            return _cooks(conn, "e.event_id = %(id)s", {"id": row["event_id"]})[0]

    def get_cook(self, event_id: int) -> CookEvent | None:
        with self._connect() as conn:
            found = _cooks(conn, "e.event_id = %(id)s", {"id": event_id})
        return found[0] if found else None

    def mark_undone(self, event_id: int, at: datetime) -> None:
        with self._connect() as conn:
            conn.execute(
                "UPDATE recipes.cook_events SET undone_at = %(at)s WHERE event_id = %(id)s",
                {"at": at, "id": event_id},
            )

    def list_cooks(self, user_id: int) -> list[CookEvent]:
        with self._connect() as conn:
            return _cooks(conn, "e.user_id = %(id)s", {"id": user_id})

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


def _params(draft: RecipeDraft) -> dict:
    return {
        "title": draft.title,
        "prep": draft.prep_time_min,
        "cook": draft.cook_time_min,
        "difficulty": draft.difficulty,
        "instructions": "\n".join(step.body for step in draft.steps),
        "servings": draft.servings,
        "photo_id": draft.photo_id,
    }


def _write_children(conn: psycopg.Connection, recipe_id: int, draft: RecipeDraft) -> None:
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO recipes.recipe_ingredients (recipe_id, ingredient_id, required_qty, is_optional) VALUES (%s, %s, %s, %s)",
            [(recipe_id, line.ingredient_id, line.required_qty, line.is_optional) for line in draft.lines],
        )
        if draft.steps:
            cur.executemany(
                "INSERT INTO recipes.recipe_steps (recipe_id, position, body, timer_sec) VALUES (%s, %s, %s, %s)",
                [(recipe_id, no, step.body, step.timer_sec) for no, step in enumerate(draft.steps, start=1)],
            )
        if draft.tags:
            cur.executemany(
                "INSERT INTO recipes.recipe_tags (recipe_id, tag) VALUES (%s, %s)",
                [(recipe_id, tag) for tag in draft.tags],
            )


def _one(conn: psycopg.Connection, recipe_id: int) -> Recipe | None:
    row = conn.execute(f"SELECT {_COLUMNS} FROM recipes.recipes WHERE recipe_id = %(id)s", {"id": recipe_id}).fetchone()
    if row is None:
        return None
    return _hydrate(conn, [row])[0]


def _hydrate(conn: psycopg.Connection, rows: list[dict]) -> list[Recipe]:
    ids = [row["recipe_id"] for row in rows]
    if not ids:
        return []
    lines: dict[int, list[RecipeLine]] = {}
    for line in conn.execute(
        """
        SELECT recipe_id, ingredient_id, required_qty, is_optional
        FROM recipes.recipe_ingredients WHERE recipe_id = ANY(%(ids)s) ORDER BY id
        """,
        {"ids": ids},
    ).fetchall():
        lines.setdefault(line["recipe_id"], []).append(
            RecipeLine(line["ingredient_id"], line["required_qty"], line["is_optional"])
        )
    steps: dict[int, list[Step]] = {}
    for step in conn.execute(
        "SELECT recipe_id, body, timer_sec FROM recipes.recipe_steps WHERE recipe_id = ANY(%(ids)s) ORDER BY recipe_id, position",
        {"ids": ids},
    ).fetchall():
        steps.setdefault(step["recipe_id"], []).append(Step(step["body"], step["timer_sec"]))
    tags: dict[int, list[str]] = {}
    for tag in conn.execute(
        "SELECT recipe_id, tag FROM recipes.recipe_tags WHERE recipe_id = ANY(%(ids)s) ORDER BY tag",
        {"ids": ids},
    ).fetchall():
        tags.setdefault(tag["recipe_id"], []).append(tag["tag"])
    return [
        Recipe(
            recipe_id=row["recipe_id"],
            title=row["title"],
            prep_time_min=row["prep_time_min"],
            cook_time_min=row["cook_time_min"],
            difficulty=row["difficulty"],
            instructions=row["instructions"] or "",
            lines=tuple(lines.get(row["recipe_id"], ())),
            servings=row["servings"],
            owner_id=row["author_id"] if row["is_custom"] else None,
            photo_id=row["photo_id"],
            steps=tuple(steps.get(row["recipe_id"], ())),
            tags=tuple(tags.get(row["recipe_id"], ())),
        )
        for row in rows
    ]


def _cooks(conn: psycopg.Connection, where: str, params: dict) -> list[CookEvent]:
    events = conn.execute(
        f"""
        SELECT e.event_id, e.user_id, e.recipe_id, e.servings, e.cooked_at, e.undone_at
        FROM recipes.cook_events e
        WHERE {where}
        ORDER BY e.cooked_at DESC, e.event_id DESC
        LIMIT 100
        """,
        params,
    ).fetchall()
    ids = [row["event_id"] for row in events]
    items: dict[int, list[Intake]] = {}
    if ids:
        for row in conn.execute(
            """
            SELECT event_id, ingredient_id, qty, location_id, purchased_on, expires_on
            FROM recipes.cook_event_items WHERE event_id = ANY(%(ids)s) ORDER BY event_id, line_no
            """,
            {"ids": ids},
        ).fetchall():
            items.setdefault(row["event_id"], []).append(
                Intake(row["ingredient_id"], row["qty"], row["location_id"], row["purchased_on"], row["expires_on"])
            )
    return [
        CookEvent(
            event_id=row["event_id"],
            user_id=row["user_id"],
            recipe_id=row["recipe_id"],
            servings=row["servings"],
            cooked_at=row["cooked_at"],
            undone_at=row["undone_at"],
            items=tuple(items.get(row["event_id"], ())),
        )
        for row in events
    ]
