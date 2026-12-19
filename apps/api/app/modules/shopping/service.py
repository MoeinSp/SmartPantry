import secrets
from collections import defaultdict
from collections.abc import Callable
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from pydantic import BaseModel

from app.modules.catalog.contracts import Ingredient, IngredientCatalog
from app.modules.shopping.contracts import PantryPort, Received, RecipeSource, StoreDirectory
from app.modules.shopping.nearby import NearbyShops, match_store
from app.modules.shopping.lines import CENT, ListRow, Purchase, PurchaseItem, ShoppingLine, ShoppingList
from app.modules.shopping.schemas import (
    BudgetIn,
    BudgetOut,
    CategoryAmount,
    FillOut,
    ItemIn,
    ItemOut,
    ItemPatch,
    ListDetailOut,
    ListIn,
    ListOut,
    ListPatch,
    PlanIn,
    PlanOut,
    PriceHistoryOut,
    PricePoint,
    PurchaseIn,
    PurchaseItemOut,
    PurchaseOut,
    ShareOut,
    SharedItemOut,
    SharedListOut,
    SpendingMonth,
    StoreQuote,
)
from app.shared.errors import BadRequestError, NotFoundError
from app.shared.jalali import last_months, month_key, month_start
from app.shared.numbers import exact_number

_MAX_QTY = Decimal("100000")
_MAX_PRICE = Decimal("1000000000")
_MAX_BUDGET = Decimal("1000000000000")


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
    latitude: str | None = None
    longitude: str | None = None


class NearbyShopOut(BaseModel):
    name: str
    latitude: float
    longitude: float
    kind: str
    # Straight line, then along the roads (null when routing was unavailable).
    straight_m: int
    road_m: int | None = None
    minutes: int | None = None
    # The known store this shop belongs to, and the open list's cost there.
    store_id: int | None = None
    store_name: str | None = None
    basket_total: str | None = None
    basket_priced: int = 0
    basket_needed: int = 0


class ShoppingService:
    def __init__(
        self,
        stores: StoreDirectory,
        catalog: IngredientCatalog,
        lines: ShoppingList,
        recipes: RecipeSource | None = None,
        pantry: PantryPort | None = None,
        today: Callable[[], date] = date.today,
        nearby: NearbyShops | None = None,
    ) -> None:
        self._stores = stores
        self._catalog = catalog
        self._lines = lines
        self._recipes = recipes
        self._pantry = pantry
        self._today = today
        self._nearby = nearby

    # ---- stores and the flat list (unchanged API) ---------------------------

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
        merged: dict[int, Decimal] = defaultdict(Decimal)
        auto: dict[int, bool] = {}
        for line in lines:
            merged[line.ingredient_id] += line.qty_needed
            auto[line.ingredient_id] = auto.get(line.ingredient_id, True) and line.is_auto_generated
        named: list[LineOut] = []
        for ingredient_id, qty in merged.items():
            ingredient = ingredients.get(ingredient_id)
            if ingredient is None:
                raise NotFoundError("shopping ingredient is missing from the catalog")
            named.append(
                LineOut(
                    ingredient_id=ingredient.ingredient_id,
                    name_fa=ingredient.name_fa,
                    unit=ingredient.unit,
                    qty_needed=exact_number(qty) or "0",
                    is_auto_generated=auto[ingredient_id],
                )
            )
        named.sort(key=lambda item: item.name_fa)
        return named

    def mark_bought(self, user_id: int, ingredient_id: int) -> list[LineOut]:
        self._lines.mark_bought(user_id, ingredient_id)
        return self.list_lines(user_id)

    def lowest_baskets(self, user_id: int, limit: int = 3, list_id: int | None = None) -> list[BasketOut]:
        if list_id is None:
            lines = self._lines.list_open(user_id)
        else:
            self._own_list(user_id, list_id)
            lines = self._lines.lines(user_id, list_id)
        if not lines or limit <= 0:
            return []
        needed: dict[int, Decimal] = defaultdict(Decimal)
        for line in lines:
            needed[line.ingredient_id] += line.qty_needed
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
                        latitude=exact_number(store.latitude),
                        longitude=exact_number(store.longitude),
                    ),
                )
            )
        ranked.sort(key=lambda item: (item[0], item[1]))
        return [item[2] for item in ranked[:limit]]

    # ---- supermarkets around the user ---------------------------------------

    def nearby(self, user_id: int, latitude: float, longitude: float, mode: str = "car") -> list[NearbyShopOut]:
        if self._nearby is None:
            raise BadRequestError("جستجوی فروشگاه‌های نزدیک در این نسخه نیست")
        try:
            shops = self._nearby.find(latitude, longitude, mode)
        except ValueError as exc:
            raise BadRequestError("موقعیت معتبر نیست") from exc
        stores = self._stores.list_stores()
        names = {store.store_id: store.name for store in stores}
        needed: dict[int, Decimal] = defaultdict(Decimal)
        for line in self._lines.list_open(user_id):
            needed[line.ingredient_id] += line.qty_needed
        out = []
        for shop in shops:
            store_id = match_store(shop.name, stores)
            total, priced = None, 0
            if store_id is not None and needed:
                prices = {price.ingredient_id: price.unit_price for price in self._stores.prices_for(store_id) or []}
                known = [ingredient for ingredient in needed if ingredient in prices]
                priced = len(known)
                if known:
                    total = exact_number(sum((needed[i] * prices[i] for i in known), Decimal(0)))
            out.append(
                NearbyShopOut(
                    name=shop.name,
                    latitude=shop.latitude,
                    longitude=shop.longitude,
                    kind=shop.kind,
                    straight_m=shop.straight_m,
                    road_m=shop.road_m,
                    minutes=shop.minutes,
                    store_id=store_id,
                    store_name=names.get(store_id) if store_id is not None else None,
                    basket_total=total,
                    basket_priced=priced,
                    basket_needed=len(needed),
                )
            )
        return out

    # ---- lists --------------------------------------------------------------

    def lists(self, user_id: int) -> list[ListOut]:
        return [self._list_out(row) for row in self._lines.lists(user_id)]

    def create_list(self, user_id: int, body: ListIn) -> ListOut:
        name = _name(body.name)
        if len(self._lines.lists(user_id)) >= 30:
            raise BadRequestError("حداکثر ۳۰ لیست خرید")
        return self._list_out(self._lines.add_list(user_id, name, body.kind))

    def update_list(self, user_id: int, list_id: int, body: ListPatch) -> ListOut:
        row = self._own_list(user_id, list_id)
        name = row.name if body.name is None else _name(body.name)
        kind = row.kind if body.kind is None else body.kind
        updated = ListRow(row.list_id, row.user_id, name, kind, row.is_default, row.share_token)
        self._lines.save_list(updated)
        return self._list_out(updated)

    def delete_list(self, user_id: int, list_id: int) -> None:
        row = self._own_list(user_id, list_id)
        if row.is_default:
            raise BadRequestError("لیست پیش‌فرض حذف نمی‌شود")
        self._lines.delete_list(user_id, list_id)

    def list_detail(self, user_id: int, list_id: int) -> ListDetailOut:
        row = self._own_list(user_id, list_id)
        return self._detail(row)

    # ---- items --------------------------------------------------------------

    def add_item(self, user_id: int, list_id: int, body: ItemIn) -> ItemOut:
        self._own_list(user_id, list_id)
        self._visible_ingredient(user_id, body.ingredient_id)
        line = self._lines.add_line(
            user_id, list_id, body.ingredient_id, _qty(body.qty), _note(body.note), auto=False
        )
        return self._items(user_id, [line])[0]

    def update_item(self, user_id: int, item_id: int, body: ItemPatch) -> ItemOut:
        line = self._lines.get_line(user_id, item_id)
        if line is None:
            raise NotFoundError("shopping line not found")
        if body.qty is not None:
            line.qty_needed = _qty(body.qty)
        if body.clear_note:
            line.note = None
        elif body.note is not None:
            line.note = _note(body.note)
        if body.checked is not None:
            line.checked = body.checked
        self._lines.save_line(line)
        return self._items(user_id, [line])[0]

    def remove_item(self, user_id: int, item_id: int) -> ItemOut:
        line = self._lines.remove_line(user_id, item_id)
        if line is None:
            raise NotFoundError("shopping line not found")
        return self._items(user_id, [line])[0]

    # ---- planned recipes and the automatic fill -----------------------------

    def plan_recipe(self, user_id: int, list_id: int, body: PlanIn) -> ListOut:
        row = self._own_list(user_id, list_id)
        recipe = None if self._recipes is None else self._recipes.planned_recipe(body.recipe_id)
        if recipe is None or recipe.owner_id not in (None, user_id):
            raise NotFoundError("recipe not found")
        self._lines.set_plan(list_id, body.recipe_id, body.servings)
        return self._list_out(row)

    def unplan_recipe(self, user_id: int, list_id: int, recipe_id: int) -> ListOut:
        row = self._own_list(user_id, list_id)
        if not self._lines.remove_plan(list_id, recipe_id):
            raise NotFoundError("recipe is not planned on this list")
        return self._list_out(row)

    def fill(self, user_id: int, list_id: int) -> FillOut:
        """Add what low stock and the planned recipes still need, minus what
        the pantry holds and what is already open on the list. Idempotent."""
        row = self._own_list(user_id, list_id)
        levels = {} if self._pantry is None else {level.ingredient_id: level for level in self._pantry.levels(user_id)}
        on_hand = {ingredient_id: level.quantity for ingredient_id, level in levels.items()}

        for_recipes: dict[int, Decimal] = defaultdict(Decimal)
        for plan in self._lines.plans(list_id):
            recipe = None if self._recipes is None else self._recipes.planned_recipe(plan.recipe_id)
            if recipe is None:
                continue
            for ingredient_id, qty, optional in recipe.lines:
                if not optional:
                    for_recipes[ingredient_id] += qty * plan.servings / recipe.servings

        needs: dict[int, tuple[Decimal, str]] = {}
        for ingredient_id, total in for_recipes.items():
            short = total - on_hand.get(ingredient_id, Decimal(0))
            if short > 0:
                needs[ingredient_id] = (short, "recipe")
        for ingredient_id, level in levels.items():
            if level.min_threshold > 0 and level.quantity <= level.min_threshold:
                low = level.min_threshold * 2 - level.quantity
                current = needs.get(ingredient_id)
                if current is None or low > current[0]:
                    needs[ingredient_id] = (low, "low")

        already: dict[int, Decimal] = defaultdict(Decimal)
        for line in self._lines.lines(user_id, list_id):
            already[line.ingredient_id] += line.qty_needed
        added = low_count = recipe_count = 0
        for ingredient_id, (qty, source) in sorted(needs.items()):
            missing = _round_up(qty - already[ingredient_id])
            if missing <= 0:
                continue
            self._lines.add_line(user_id, list_id, ingredient_id, missing, None, auto=True)
            added += 1
            if source == "low":
                low_count += 1
            else:
                recipe_count += 1
        return FillOut(added=added, low_stock=low_count, from_recipes=recipe_count, detail=self._detail(row))

    # ---- sharing ------------------------------------------------------------

    def share(self, user_id: int, list_id: int) -> ShareOut:
        row = self._own_list(user_id, list_id)
        if row.share_token is None:
            row = ListRow(row.list_id, row.user_id, row.name, row.kind, row.is_default, secrets.token_urlsafe(16))
            self._lines.save_list(row)
        return ShareOut(token=row.share_token or "", path=f"/api/shopping/shared/{row.share_token}", text=self._text(row))

    def unshare(self, user_id: int, list_id: int) -> ListOut:
        row = self._own_list(user_id, list_id)
        updated = ListRow(row.list_id, row.user_id, row.name, row.kind, row.is_default, None)
        self._lines.save_list(updated)
        return self._list_out(updated)

    def shared(self, token: str) -> SharedListOut:
        row = self._lines.list_by_token(token)
        if row is None:
            raise NotFoundError("shared list not found")
        items = self._items(row.user_id, self._lines.lines(row.user_id, row.list_id))
        return SharedListOut(
            name=row.name,
            items=[
                SharedItemOut(
                    name_fa=item.name_fa, unit=item.unit, qty_needed=item.qty_needed, note=item.note, checked=item.checked
                )
                for item in items
            ],
            text=self._text(row),
        )

    # ---- purchases ------------------------------------------------------------

    def record_purchase(self, user_id: int, body: PurchaseIn) -> PurchaseOut:
        if body.list_id is not None:
            self._own_list(user_id, body.list_id)
        if body.store_id is not None and self._stores.get_store(body.store_id) is None:
            raise NotFoundError("store not found")
        purchased_on = body.purchased_on or self._today()
        if purchased_on > self._today():
            raise BadRequestError("تاریخ خرید نمی‌تواند در آینده باشد")
        items: list[PurchaseItem] = []
        closing: list[int] = []
        received: list[Received] = []
        for entry in body.items:
            ingredient = self._visible_ingredient(user_id, entry.ingredient_id)
            qty = _qty(entry.qty)
            price = None if entry.unit_price in (None, "") else _price(entry.unit_price)
            if entry.item_id is not None:
                line = self._lines.get_line(user_id, entry.item_id)
                if line is None or line.ingredient_id != entry.ingredient_id:
                    raise NotFoundError("shopping line not found")
                closing.append(entry.item_id)
            items.append(PurchaseItem(entry.ingredient_id, qty, price))
            if entry.to_pantry:
                expires = entry.expires_on or _expiry(ingredient, purchased_on)
                if expires is not None and expires < purchased_on:
                    raise BadRequestError("تاریخ انقضا قبل از تاریخ خرید است")
                received.append(Received(entry.ingredient_id, qty, purchased_on, expires, entry.location_id))
        if received and self._pantry is not None:
            # The pantry checks quantities and locations; a refusal leaves no purchase behind.
            self._pantry.receive(user_id, received)
        purchase = self._lines.record_purchase(user_id, body.list_id, body.store_id, purchased_on, items, closing)
        return self._purchase_out(purchase)

    def purchases(self, user_id: int, month: str | None = None) -> list[PurchaseOut]:
        since = None if month is None else month_start(_month(month))
        rows = [
            purchase
            for purchase in self._lines.purchases(user_id, since)
            if month is None or month_key(purchase.purchased_on) == month
        ]
        rows.sort(key=lambda purchase: (purchase.purchased_on, purchase.purchase_id), reverse=True)
        return [self._purchase_out(purchase) for purchase in rows]

    def price_history(self, user_id: int, ingredient_id: int) -> PriceHistoryOut:
        ingredient = self._visible_ingredient(user_id, ingredient_id)
        stores = {store.store_id: store for store in self._stores.list_stores()}
        points: list[PricePoint] = []
        for purchase in sorted(self._lines.purchases(user_id), key=lambda p: (p.purchased_on, p.purchase_id)):
            for item in purchase.items:
                if item.ingredient_id == ingredient_id and item.unit_price is not None:
                    store = stores.get(purchase.store_id) if purchase.store_id is not None else None
                    points.append(
                        PricePoint(
                            purchased_on=purchase.purchased_on,
                            unit_price=exact_number(item.unit_price) or "0",
                            store_name=None if store is None else store.name,
                        )
                    )
        quotes: list[StoreQuote] = []
        for store in stores.values():
            for price in self._stores.prices_for(store.store_id) or []:
                if price.ingredient_id == ingredient_id:
                    quotes.append(
                        StoreQuote(
                            store_id=store.store_id, store_name=store.name, unit_price=exact_number(price.unit_price) or "0"
                        )
                    )
        quotes.sort(key=lambda quote: (Decimal(quote.unit_price), quote.store_id))
        paid = [Decimal(point.unit_price) for point in points]
        change = None
        if len(paid) >= 2 and paid[0] > 0:
            change = ((paid[-1] - paid[0]) * 100 / paid[0]).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
        return PriceHistoryOut(
            ingredient_id=ingredient.ingredient_id,
            name_fa=ingredient.name_fa,
            unit=ingredient.unit,
            points=points,
            store_prices=quotes,
            latest=exact_number(paid[-1]) if paid else None,
            average=exact_number((sum(paid) / len(paid)).quantize(CENT, rounding=ROUND_HALF_UP)) if paid else None,
            change_pct=None if change is None else format(change, "f"),
        )

    # ---- budget and spending ----------------------------------------------------

    def budget(self, user_id: int, month: str | None = None) -> BudgetOut:
        key = month_key(self._today()) if month is None else _month(month)
        spent, by_category = self._month_spending(user_id, key)
        amount = self._lines.get_budget(user_id)
        remaining = None if amount is None else amount - spent
        percent = None if amount is None or amount <= 0 else int((spent * 100 / amount).to_integral_value(ROUND_HALF_UP))
        return BudgetOut(
            month=key,
            monthly_amount=exact_number(amount),
            spent=exact_number(spent) or "0",
            remaining=exact_number(remaining),
            percent_used=percent,
            by_category=by_category,
        )

    def set_budget(self, user_id: int, body: BudgetIn) -> BudgetOut:
        if body.monthly_amount in (None, ""):
            self._lines.set_budget(user_id, None)
        else:
            amount = _price(body.monthly_amount)
            if amount <= 0 or amount > _MAX_BUDGET:
                raise BadRequestError("بودجه باید عددی مثبت باشد")
            self._lines.set_budget(user_id, amount)
        return self.budget(user_id)

    def spending(self, user_id: int, months: int = 6) -> list[SpendingMonth]:
        if not 1 <= months <= 24:
            raise BadRequestError("months must be between 1 and 24")
        keys = last_months(self._today(), months)
        # One read for the whole range (oldest month first), split by month here.
        purchases = self._lines.purchases(user_id, month_start(keys[0]))
        ingredients = self._catalog.get_ingredients(sorted({item.ingredient_id for p in purchases for item in p.items}))
        by_month: dict[str, list[Purchase]] = defaultdict(list)
        for purchase in purchases:
            by_month[month_key(purchase.purchased_on)].append(purchase)
        rows = []
        for key in keys:
            total, by_category = self._month_totals(by_month.get(key, []), ingredients)
            rows.append(SpendingMonth(month=key, total=exact_number(total) or "0", by_category=by_category))
        return rows

    # ---- helpers ------------------------------------------------------------

    def _month_spending(self, user_id: int, key: str) -> tuple[Decimal, list[CategoryAmount]]:
        rows = [p for p in self._lines.purchases(user_id, month_start(key)) if month_key(p.purchased_on) == key]
        ingredients = self._catalog.get_ingredients([item.ingredient_id for p in rows for item in p.items])
        return self._month_totals(rows, ingredients)

    @staticmethod
    def _month_totals(rows: list[Purchase], ingredients: dict[int, Ingredient]) -> tuple[Decimal, list[CategoryAmount]]:
        totals: dict[str, Decimal] = defaultdict(Decimal)
        for purchase in rows:
            for item in purchase.items:
                if item.line_total is None:
                    continue
                ingredient = ingredients.get(item.ingredient_id)
                totals["other" if ingredient is None else ingredient.category] += item.line_total
        spent = sum(totals.values(), Decimal(0))
        by_category = [
            CategoryAmount(category=category, amount=exact_number(amount) or "0")
            for category, amount in sorted(totals.items(), key=lambda pair: (-pair[1], pair[0]))
        ]
        return spent, by_category

    def _own_list(self, user_id: int, list_id: int) -> ListRow:
        row = self._lines.get_list(user_id, list_id)
        if row is None:
            raise NotFoundError("shopping list not found")
        return row

    def _visible_ingredient(self, user_id: int, ingredient_id: int) -> Ingredient:
        ingredient = self._catalog.get_ingredient(ingredient_id)
        if ingredient is None or ingredient.owner_id not in (None, user_id):
            raise NotFoundError("ingredient not found")
        return ingredient

    def _list_out(self, row: ListRow) -> ListOut:
        lines = self._lines.lines(row.user_id, row.list_id)
        plans: list[PlanOut] = []
        for plan in self._lines.plans(row.list_id):
            recipe = None if self._recipes is None else self._recipes.planned_recipe(plan.recipe_id)
            if recipe is not None:
                plans.append(PlanOut(recipe_id=plan.recipe_id, title=recipe.title, servings=plan.servings))
        return ListOut(
            list_id=row.list_id,
            name=row.name,
            kind=row.kind,
            is_default=row.is_default,
            shared=row.share_token is not None,
            open_count=len(lines),
            checked_count=sum(1 for line in lines if line.checked),
            plans=plans,
        )

    def _detail(self, row: ListRow) -> ListDetailOut:
        items = self._items(row.user_id, self._lines.lines(row.user_id, row.list_id))
        total = sum(
            (Decimal(item.qty_needed) * Decimal(item.last_price) for item in items if item.last_price is not None),
            Decimal(0),
        ).quantize(CENT, rounding=ROUND_HALF_UP)
        return ListDetailOut(list=self._list_out(row), items=items, estimated_total=exact_number(total) or "0")

    def _items(self, user_id: int, lines: list[ShoppingLine]) -> list[ItemOut]:
        ingredients = self._catalog.get_ingredients([line.ingredient_id for line in lines])
        prices = self._known_prices(user_id, {line.ingredient_id for line in lines})
        today = self._today()
        out: list[ItemOut] = []
        for line in lines:
            ingredient = ingredients.get(line.ingredient_id)
            if ingredient is None:
                raise NotFoundError("shopping ingredient is missing from the catalog")
            out.append(
                ItemOut(
                    item_id=line.item_id,
                    list_id=line.list_id,
                    ingredient_id=line.ingredient_id,
                    name_fa=ingredient.name_fa,
                    unit=ingredient.unit,
                    category=ingredient.category,
                    qty_needed=exact_number(line.qty_needed) or "0",
                    is_auto_generated=line.is_auto_generated,
                    note=line.note,
                    checked=line.checked,
                    last_price=exact_number(prices.get(line.ingredient_id)),
                    suggested_expires_on=_expiry(ingredient, today),
                )
            )
        out.sort(key=lambda item: (item.category, item.name_fa, item.item_id))
        return out

    def _known_prices(self, user_id: int, ingredient_ids: set[int]) -> dict[int, Decimal]:
        if not ingredient_ids:
            return {}
        known: dict[int, Decimal] = {}
        for store in self._stores.list_stores():
            for price in self._stores.prices_for(store.store_id) or []:
                if price.ingredient_id in ingredient_ids:
                    current = known.get(price.ingredient_id)
                    if current is None or price.unit_price < current:
                        known[price.ingredient_id] = price.unit_price
        # What the user really paid most recently wins over store quotes.
        for purchase in sorted(self._lines.purchases(user_id), key=lambda p: (p.purchased_on, p.purchase_id)):
            for item in purchase.items:
                if item.ingredient_id in ingredient_ids and item.unit_price is not None:
                    known[item.ingredient_id] = item.unit_price
        return known

    def _purchase_out(self, purchase: Purchase) -> PurchaseOut:
        ingredients = self._catalog.get_ingredients([item.ingredient_id for item in purchase.items])
        store = None if purchase.store_id is None else self._stores.get_store(purchase.store_id)
        items = []
        for item in purchase.items:
            ingredient = ingredients.get(item.ingredient_id)
            items.append(
                PurchaseItemOut(
                    ingredient_id=item.ingredient_id,
                    name_fa="?" if ingredient is None else ingredient.name_fa,
                    unit="" if ingredient is None else ingredient.unit,
                    category="other" if ingredient is None else ingredient.category,
                    qty=exact_number(item.qty) or "0",
                    unit_price=exact_number(item.unit_price),
                    line_total=exact_number(item.line_total),
                )
            )
        return PurchaseOut(
            purchase_id=purchase.purchase_id,
            purchased_on=purchase.purchased_on,
            month=month_key(purchase.purchased_on),
            list_id=purchase.list_id,
            store_id=purchase.store_id,
            store_name=None if store is None else store.name,
            total=exact_number(purchase.total) or "0",
            items=items,
        )

    def _text(self, row: ListRow) -> str:
        items = self._items(row.user_id, self._lines.lines(row.user_id, row.list_id))
        body = [f"🛒 {row.name}"]
        for item in items:
            mark = "✅" if item.checked else "▫️"
            note = f" ({item.note})" if item.note else ""
            body.append(f"{mark} {item.name_fa}: {item.qty_needed} {item.unit}{note}")
        if not items:
            body.append("لیست خالی است.")
        return "\n".join(body)

    def _store(self, store) -> StoreOut:
        return StoreOut(
            store_id=store.store_id,
            name=store.name,
            chain_brand=store.chain_brand,
            latitude=exact_number(store.latitude) or "0",
            longitude=exact_number(store.longitude) or "0",
        )


def _decimal(value: str) -> Decimal:
    try:
        number = Decimal(str(value).strip())
    except (InvalidOperation, ValueError) as exc:
        raise BadRequestError("عدد نامعتبر است") from exc
    if not number.is_finite():
        raise BadRequestError("عدد نامعتبر است")
    return number


def _qty(value: str) -> Decimal:
    number = _decimal(value)
    if number <= 0 or number > _MAX_QTY or number != number.quantize(Decimal("0.001")):
        raise BadRequestError("مقدار باید مثبت و حداکثر با سه رقم اعشار باشد")
    return number


def _price(value: str) -> Decimal:
    number = _decimal(value)
    if number < 0 or number > _MAX_PRICE or number != number.quantize(CENT):
        raise BadRequestError("قیمت باید نامنفی و حداکثر با دو رقم اعشار باشد")
    return number


def _round_up(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.001"), rounding="ROUND_CEILING")


def _name(value: str) -> str:
    name = " ".join(value.split())
    if not name:
        raise BadRequestError("نام لیست لازم است")
    return name


def _note(value: str | None) -> str | None:
    if value is None:
        return None
    note = value.strip()
    return note or None


def _month(value: str) -> str:
    parts = value.split("-")
    if len(parts) != 2 or not all(part.isdigit() for part in parts) or not 1 <= int(parts[1]) <= 12:
        raise BadRequestError("ماه باید به شکل 1405-09 باشد")
    return f"{int(parts[0]):04d}-{int(parts[1]):02d}"


def _expiry(ingredient: Ingredient, purchased_on: date) -> date | None:
    if not ingredient.default_shelf_life_days:
        return None
    return purchased_on + timedelta(days=ingredient.default_shelf_life_days)
