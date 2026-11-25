from pydantic import BaseModel

from app.modules.catalog.contracts import Ingredient
from app.shared.numbers import exact_number


class IngredientOut(BaseModel):
    ingredient_id: int
    name_fa: str
    name_en: str | None
    category: str
    unit: str
    calories_per_unit: str | None
    default_shelf_life_days: int | None

    @classmethod
    def from_record(cls, record: Ingredient) -> "IngredientOut":
        return cls(
            ingredient_id=record.ingredient_id,
            name_fa=record.name_fa,
            name_en=record.name_en,
            category=record.category,
            unit=record.unit,
            calories_per_unit=exact_number(record.calories_per_unit),
            default_shelf_life_days=record.default_shelf_life_days,
        )
