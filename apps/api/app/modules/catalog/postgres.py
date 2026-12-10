from contextlib import AbstractContextManager
from decimal import Decimal

import psycopg

from app.modules.catalog.contracts import Ingredient, IngredientDraft
from app.shared.db import connect
from app.shared.errors import ConflictError

_COLUMNS = """
    ingredient_id, name_fa, name_en, category::text AS category, unit::text AS unit,
    calories_per_unit, default_shelf_life_days, owner_id, photo_id, protein_per_unit
"""


class PostgresIngredientCatalog:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def list_ingredients(self, category: str | None = None, user_id: int | None = None) -> list[Ingredient]:
        query = f"""
            SELECT {_COLUMNS}
            FROM catalog.ingredients
            WHERE (%(category)s::text IS NULL OR category::text = %(category)s)
              AND (owner_id IS NULL OR owner_id = %(user_id)s)
            ORDER BY name_fa, ingredient_id
        """
        with self._connect() as conn:
            rows = conn.execute(query, {"category": category, "user_id": user_id}).fetchall()
        return [_ingredient(row) for row in rows]

    def get_ingredient(self, ingredient_id: int) -> Ingredient | None:
        return self.get_ingredients([ingredient_id]).get(ingredient_id)

    def get_ingredients(self, ingredient_ids: list[int]) -> dict[int, Ingredient]:
        if not ingredient_ids:
            return {}
        query = f"SELECT {_COLUMNS} FROM catalog.ingredients WHERE ingredient_id = ANY(%(ids)s)"
        with self._connect() as conn:
            rows = conn.execute(query, {"ids": ingredient_ids}).fetchall()
        return {row["ingredient_id"]: _ingredient(row) for row in rows}

    def add_custom(self, user_id: int, draft: IngredientDraft) -> Ingredient:
        query = f"""
            INSERT INTO catalog.ingredients
                (name_fa, name_en, category, unit, calories_per_unit, protein_per_unit,
                 default_shelf_life_days, photo_id, owner_id)
            VALUES (%(name_fa)s, %(name_en)s, %(category)s::catalog.ingredient_category,
                    %(unit)s::catalog.unit_code, %(calories)s, %(protein)s, %(shelf)s,
                    %(photo_id)s, %(owner_id)s)
            RETURNING {_COLUMNS}
        """
        with self._connect() as conn:
            row = conn.execute(query, {**_params(draft), "owner_id": user_id}).fetchone()
        return _ingredient(row)

    def update_custom(self, ingredient_id: int, draft: IngredientDraft) -> Ingredient:
        query = f"""
            UPDATE catalog.ingredients
            SET name_fa = %(name_fa)s, name_en = %(name_en)s,
                category = %(category)s::catalog.ingredient_category, unit = %(unit)s::catalog.unit_code,
                calories_per_unit = %(calories)s, protein_per_unit = %(protein)s,
                default_shelf_life_days = %(shelf)s, photo_id = %(photo_id)s
            WHERE ingredient_id = %(id)s AND owner_id IS NOT NULL
            RETURNING {_COLUMNS}
        """
        with self._connect() as conn:
            row = conn.execute(query, {**_params(draft), "id": ingredient_id}).fetchone()
        return _ingredient(row)

    def delete_custom(self, ingredient_id: int) -> bool:
        try:
            with self._connect() as conn:
                conn.execute(
                    "DELETE FROM catalog.ingredients WHERE ingredient_id = %(id)s AND owner_id IS NOT NULL",
                    {"id": ingredient_id},
                )
        except psycopg.errors.ForeignKeyViolation:
            return False
        return True

    # ---- admin panel: the shared catalog ---------------------------------------

    def add_shared(self, draft: IngredientDraft) -> Ingredient:
        query = f"""
            INSERT INTO catalog.ingredients
                (name_fa, name_en, category, unit, calories_per_unit, protein_per_unit,
                 default_shelf_life_days, photo_id)
            VALUES (%(name_fa)s, %(name_en)s, %(category)s::catalog.ingredient_category,
                    %(unit)s::catalog.unit_code, %(calories)s, %(protein)s, %(shelf)s, %(photo_id)s)
            RETURNING {_COLUMNS}
        """
        try:
            with self._connect() as conn:
                row = conn.execute(query, _params(draft)).fetchone()
        except psycopg.errors.UniqueViolation as exc:
            raise ConflictError("ماده‌ای با همین نام هست") from exc
        return _ingredient(row)

    def update_shared(self, ingredient_id: int, draft: IngredientDraft) -> Ingredient | None:
        query = f"""
            UPDATE catalog.ingredients
            SET name_fa = %(name_fa)s, name_en = %(name_en)s,
                category = %(category)s::catalog.ingredient_category, unit = %(unit)s::catalog.unit_code,
                calories_per_unit = %(calories)s, protein_per_unit = %(protein)s,
                default_shelf_life_days = %(shelf)s, photo_id = %(photo_id)s
            WHERE ingredient_id = %(id)s AND owner_id IS NULL
            RETURNING {_COLUMNS}
        """
        try:
            with self._connect() as conn:
                row = conn.execute(query, {**_params(draft), "id": ingredient_id}).fetchone()
        except psycopg.errors.UniqueViolation as exc:
            raise ConflictError("ماده‌ای با همین نام هست") from exc
        return None if row is None else _ingredient(row)

    def conversions(self, ingredient_id: int) -> dict[str, Decimal]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT unit, factor FROM catalog.unit_conversions WHERE ingredient_id = %(id)s",
                {"id": ingredient_id},
            ).fetchall()
        return {row["unit"]: row["factor"] for row in rows}

    def set_conversion(self, ingredient_id: int, unit: str, factor: Decimal) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO catalog.unit_conversions (ingredient_id, unit, factor)
                VALUES (%(id)s, %(unit)s, %(factor)s)
                ON CONFLICT (ingredient_id, unit) DO UPDATE SET factor = EXCLUDED.factor
                """,
                {"id": ingredient_id, "unit": unit, "factor": factor},
            )

    def remove_conversion(self, ingredient_id: int, unit: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM catalog.unit_conversions WHERE ingredient_id = %(id)s AND unit = %(unit)s",
                {"id": ingredient_id, "unit": unit},
            )
            return cur.rowcount > 0

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)


def _params(draft: IngredientDraft) -> dict:
    return {
        "name_fa": draft.name_fa,
        "name_en": draft.name_en,
        "category": draft.category,
        "unit": draft.unit,
        "calories": draft.calories_per_unit,
        "protein": draft.protein_per_unit,
        "shelf": draft.default_shelf_life_days,
        "photo_id": draft.photo_id,
    }


def _ingredient(row: dict) -> Ingredient:
    return Ingredient(
        ingredient_id=row["ingredient_id"],
        name_fa=row["name_fa"],
        name_en=row["name_en"],
        category=row["category"],
        unit=row["unit"],
        calories_per_unit=row["calories_per_unit"],
        default_shelf_life_days=row["default_shelf_life_days"],
        owner_id=row["owner_id"],
        photo_id=row["photo_id"],
        protein_per_unit=row["protein_per_unit"],
    )
