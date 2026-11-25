import psycopg
from psycopg.rows import dict_row

from app.modules.catalog.contracts import Ingredient


class PostgresIngredientCatalog:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def list_ingredients(self, category: str | None = None) -> list[Ingredient]:
        query = """
            SELECT ingredient_id, name_fa, name_en, category::text AS category, unit::text AS unit,
                   calories_per_unit, default_shelf_life_days
            FROM catalog.ingredients
            WHERE (%(category)s::text IS NULL OR category::text = %(category)s)
            ORDER BY name_fa, ingredient_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"category": category}).fetchall()
        return [_ingredient(row) for row in rows]

    def get_ingredient(self, ingredient_id: int) -> Ingredient | None:
        found = self.get_ingredients([ingredient_id])
        return found.get(ingredient_id)

    def get_ingredients(self, ingredient_ids: list[int]) -> dict[int, Ingredient]:
        if not ingredient_ids:
            return {}
        query = """
            SELECT ingredient_id, name_fa, name_en, category::text AS category, unit::text AS unit,
                   calories_per_unit, default_shelf_life_days
            FROM catalog.ingredients
            WHERE ingredient_id = ANY(%(ids)s)
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"ids": ingredient_ids}).fetchall()
        return {row["ingredient_id"]: _ingredient(row) for row in rows}

    def _connect(self) -> psycopg.Connection:
        return psycopg.connect(self._database_url, row_factory=dict_row)


def _ingredient(row: dict) -> Ingredient:
    return Ingredient(
        ingredient_id=row["ingredient_id"],
        name_fa=row["name_fa"],
        name_en=row["name_en"],
        category=row["category"],
        unit=row["unit"],
        calories_per_unit=row["calories_per_unit"],
        default_shelf_life_days=row["default_shelf_life_days"],
    )
