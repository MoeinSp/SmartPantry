from pydantic import BaseModel, Field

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
    protein_per_unit: str | None = None
    photo_id: int | None = None
    is_custom: bool = False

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
            protein_per_unit=exact_number(record.protein_per_unit),
            photo_id=record.photo_id,
            is_custom=record.owner_id is not None,
        )


class IngredientIn(BaseModel):
    name_fa: str = Field(min_length=1, max_length=120)
    name_en: str | None = Field(default=None, max_length=120)
    category: str = "other"
    unit: str
    calories_per_unit: str | None = None
    protein_per_unit: str | None = None
    default_shelf_life_days: int | None = Field(default=None, ge=0, le=3650)
    photo_id: int | None = None


class ConversionIn(BaseModel):
    # How many of the ingredient's base unit one `unit` holds, e.g. 1 cup of rice = 185 g.
    factor: str


class ConversionOut(BaseModel):
    unit: str
    factor: str
    built_in: bool


class ConvertOut(BaseModel):
    ingredient_id: int
    qty: str
    unit: str
    base_qty: str
    base_unit: str
