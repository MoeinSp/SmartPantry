import psycopg
from psycopg.rows import dict_row

from app.modules.recipes.contracts import Recipe, RecipeLine


class PostgresRecipeBook:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def list_recipes(self, max_cook_time_min: int | None = None) -> list[Recipe]:
        query = """
            SELECT recipe_id, title, prep_time_min, cook_time_min, difficulty::text AS difficulty, instructions
            FROM recipes.recipes
            WHERE (%(max_cook_time_min)s::int IS NULL OR cook_time_min <= %(max_cook_time_min)s)
            ORDER BY title, recipe_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"max_cook_time_min": max_cook_time_min}).fetchall()
            lines = self._lines(conn, [row["recipe_id"] for row in rows])
        return [_recipe(row, lines.get(row["recipe_id"], ())) for row in rows]

    def get_recipe(self, recipe_id: int) -> Recipe | None:
        query = """
            SELECT recipe_id, title, prep_time_min, cook_time_min, difficulty::text AS difficulty, instructions
            FROM recipes.recipes
            WHERE recipe_id = %(recipe_id)s
        """
        with self._connect() as conn:
            row = conn.execute(query, {"recipe_id": recipe_id}).fetchone()
            if row is None:
                return None
            lines = self._lines(conn, [recipe_id])
        return _recipe(row, lines.get(recipe_id, ()))

    def _lines(self, conn: psycopg.Connection, recipe_ids: list[int]) -> dict[int, tuple[RecipeLine, ...]]:
        if not recipe_ids:
            return {}
        query = """
            SELECT recipe_id, ingredient_id, required_qty, is_optional
            FROM recipes.recipe_ingredients
            WHERE recipe_id = ANY(%(ids)s)
            ORDER BY id
        """
        grouped: dict[int, list[RecipeLine]] = {}
        for row in conn.execute(query, {"ids": recipe_ids}).fetchall():
            grouped.setdefault(row["recipe_id"], []).append(
                RecipeLine(row["ingredient_id"], row["required_qty"], row["is_optional"])
            )
        return {recipe_id: tuple(lines) for recipe_id, lines in grouped.items()}

    def _connect(self) -> psycopg.Connection:
        return psycopg.connect(self._database_url, row_factory=dict_row)


def _recipe(row: dict, lines: tuple[RecipeLine, ...]) -> Recipe:
    return Recipe(
        recipe_id=row["recipe_id"],
        title=row["title"],
        prep_time_min=row["prep_time_min"],
        cook_time_min=row["cook_time_min"],
        difficulty=row["difficulty"],
        instructions=row["instructions"],
        lines=lines,
    )
