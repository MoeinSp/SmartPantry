from decimal import Decimal

from pydantic import BaseModel

from app.modules.catalog.contracts import IngredientCatalog
from app.modules.shopping.contracts import StoreDirectory
from app.modules.shopping.lines import ShoppingList
from app.shared.errors import NotFoundError
from app.shared.numbers import exact_number


class StoreOut(BaseModel):
    store_id: int
    name: str
    chain_brand: str | None
    latitude: str
    longitude: str


class StorePriceOut(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    unit_price: str


class LineOut(BaseModel):
    ingredient_id: int
    name_fa: str
    unit: str
    qty_needed: str
    is_auto_generated: bool


class BasketOut(BaseModel):
    store_id: int
    store_name: str
    chain_brand: str | None
    total_basket_cost: str
    available_items_count: int


class ShoppingService:
    def __init__(self, stores: StoreDirectory, catalog: IngredientCatalog, lines: ShoppingList) -> None:
        self._stores = stores
        self._catalog = catalog
        self._lines = lines

    def list_stores(self) -> list[StoreOut]:
        return [self._store(store) for store in self._stores.list_stores()]

    def list_prices(self, store_id: int) -> list[StorePriceOut]:
        prices = self._stores.prices_for(store_id)
        if prices is None:
            raise NotFoundError("store not found")
        ingredients = self._catalog.get_ingredients([price.ingredient_id for price in prices])
        named: list[StorePriceOut] = []
        for price in prices:
            ingredient = ingredients.get(price.ingredient_id)
            if ingredient is None:
                raise NotFoundError("priced ingredient is missing from the catalog")
            named.append(
                StorePriceOut(
                    ingredient_id=ingredient.ingredient_id,
                    name_fa=ingredient.name_fa,
                    unit=ingredient.unit,
                    unit_price=exact_number(price.unit_price) or "0",
                )
            )
        named.sort(key=lambda item: item.name_fa)
        return named

    def list_lines(self, user_id: int) -> list[LineOut]:
        lines = self._lines.list_open(user_id)
        ingredients = self._catalog.get_ingredients([line.ingredient_id for line in lines])
        named: list[LineOut] = []
        for line in lines:
            ingredient = ingredients.get(line.ingredient_id)
            if ingredient is None:
                raise NotFoundError("shopping ingredient is missing from the catalog")
            named.append(
                LineOut(
                    ingredient_id=ingredient.ingredient_id,
                    name_fa=ingredient.name_fa,
                    unit=ingredient.unit,
                    qty_needed=exact_number(line.qty_needed) or "0",
                    is_auto_generated=line.is_auto_generated,
                )
            )
        named.sort(key=lambda item: item.name_fa)
        return named

    def mark_bought(self, user_id: int, ingredient_id: int) -> list[LineOut]:
        self._lines.mark_bought(user_id, ingredient_id)
        return self.list_lines(user_id)

    def lowest_baskets(self, user_id: int, limit: int = 3) -> list[BasketOut]:
        lines = self._lines.list_open(user_id)
        if not lines or limit <= 0:
            return []
        needed = {line.ingredient_id: line.qty_needed for line in lines}
        ranked: list[tuple[Decimal, int, BasketOut]] = []
        for store in self._stores.list_stores():
            prices = self._stores.prices_for(store.store_id)
            if prices is None:
                continue
            by_ingredient = {price.ingredient_id: price.unit_price for price in prices}
            if not set(needed) <= set(by_ingredient):
                continue
            total = sum((needed[ingredient_id] * by_ingredient[ingredient_id] for ingredient_id in needed), Decimal(0))
            ranked.append(
                (
                    total,
                    store.store_id,
                    BasketOut(
                        store_id=store.store_id,
                        store_name=store.name,
                        chain_brand=store.chain_brand,
                        total_basket_cost=exact_number(total) or "0",
                        available_items_count=len(needed),
                    ),
                )
            )
        ranked.sort(key=lambda item: (item[0], item[1]))
        return [item[2] for item in ranked[:limit]]

    def _store(self, store) -> StoreOut:
        return StoreOut(
            store_id=store.store_id,
            name=store.name,
            chain_brand=store.chain_brand,
            latitude=exact_number(store.latitude) or "0",
            longitude=exact_number(store.longitude) or "0",
        )
