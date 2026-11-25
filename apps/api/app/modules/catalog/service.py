from app.modules.catalog.contracts import CATEGORIES, IngredientCatalog
from app.modules.catalog.schemas import IngredientOut
from app.shared.errors import BadRequestError, NotFoundError


class CatalogService:
    def __init__(self, catalog: IngredientCatalog) -> None:
        self._catalog = catalog

    def list_ingredients(self, category: str | None) -> list[IngredientOut]:
        if category is not None and category not in CATEGORIES:
            raise BadRequestError("unknown category")
        return [IngredientOut.from_record(item) for item in self._catalog.list_ingredients(category)]

    def get_ingredient(self, ingredient_id: int) -> IngredientOut:
        record = self._catalog.get_ingredient(ingredient_id)
        if record is None:
            raise NotFoundError("ingredient not found")
        return IngredientOut.from_record(record)
