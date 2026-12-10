"""The admin panel's rules. Every route checks is_admin before it gets here."""

from decimal import Decimal

from app.modules.admin.contracts import (
    AccountAdmin,
    AdminAccount,
    AdminIngredient,
    CatalogAdmin,
    IngredientFields,
    StoreAdmin,
    UsageReport,
)
from app.modules.admin.schemas import (
    AdminIngredientIn,
    AdminIngredientOut,
    AdminOverviewOut,
    AdminPriceRowOut,
    AdminPricesIn,
    AdminPricesOut,
    AdminStoreIn,
    AdminStoreOut,
    AdminUserOut,
    AdminUsersOut,
)
from app.shared.errors import BadRequestError, ForbiddenError, NotFoundError
from app.shared.numbers import exact_number


class AdminService:
    def __init__(self, accounts: AccountAdmin, stores: StoreAdmin, catalog: CatalogAdmin, usage: UsageReport) -> None:
        self._accounts = accounts
        self._stores = stores
        self._catalog = catalog
        self._usage = usage

    # ---- access ---------------------------------------------------------------

    def require_admin(self, user_id: int) -> int:
        account = self._accounts.by_id(user_id)
        if account is None or not account.is_admin:
            raise ForbiddenError("این بخش فقط برای مدیر است")
        return user_id

    # ---- dashboard ------------------------------------------------------------

    def overview(self) -> AdminOverviewOut:
        signups = self._accounts.signups()
        usage = self._usage.usage()
        stores = self._stores.list_stores()
        prices = sum(len(self._stores.prices_for(store.store_id) or []) for store in stores)
        return AdminOverviewOut(
            users_total=signups["total"],
            users_today=signups["today"],
            users_week=signups["week"],
            users_month=signups["month"],
            users_with_phone=signups["with_phone"],
            shared_ingredients=len(self._shared()),
            stores=len(stores),
            prices=prices,
            **usage,
        )

    # ---- stores and prices ----------------------------------------------------

    def stores(self) -> list[AdminStoreOut]:
        return [self._store_out(store) for store in self._stores.list_stores()]

    def add_store(self, body: AdminStoreIn) -> AdminStoreOut:
        store = self._stores.add_store(_text(body.name), _optional(body.chain_brand))
        return self._store_out(store)

    def update_store(self, store_id: int, body: AdminStoreIn) -> AdminStoreOut:
        store = self._stores.update_store(store_id, _text(body.name), _optional(body.chain_brand))
        if store is None:
            raise NotFoundError("فروشگاه پیدا نشد")
        return self._store_out(store)

    def delete_store(self, store_id: int) -> None:
        if not self._stores.delete_store(store_id):
            raise NotFoundError("فروشگاه پیدا نشد")

    def prices(self, store_id: int) -> list[AdminPriceRowOut]:
        prices = self._prices_of(store_id)
        return [
            AdminPriceRowOut(
                ingredient_id=item.ingredient_id,
                name_fa=item.name_fa,
                name_en=item.name_en,
                category=item.category,
                unit=item.unit,
                unit_price=exact_number(prices.get(item.ingredient_id)),
            )
            for item in self._shared()
        ]

    def set_price(self, store_id: int, ingredient_id: int, unit_price: Decimal) -> AdminPriceRowOut:
        self._prices_of(store_id)
        item = self._shared_ingredient(ingredient_id)
        saved = self._stores.set_price(store_id, ingredient_id, unit_price)
        return AdminPriceRowOut(
            ingredient_id=item.ingredient_id,
            name_fa=item.name_fa,
            name_en=item.name_en,
            category=item.category,
            unit=item.unit,
            unit_price=exact_number(saved.unit_price),
        )

    def delete_price(self, store_id: int, ingredient_id: int) -> None:
        self._prices_of(store_id)
        self._stores.delete_price(store_id, ingredient_id)

    def set_prices(self, store_id: int, body: AdminPricesIn) -> AdminPricesOut:
        """All lines are checked before any is written, so a bad line changes nothing."""
        self._prices_of(store_id)
        shared = {item.ingredient_id for item in self._shared()}
        unknown = sorted({line.ingredient_id for line in body.prices} - shared)
        if unknown:
            raise BadRequestError(f"این شناسه‌ها در کاتالوگ نیستند: {', '.join(map(str, unknown))}")
        saved = removed = 0
        for line in body.prices:
            if line.unit_price is None:
                removed += self._stores.delete_price(store_id, line.ingredient_id)
            else:
                self._stores.set_price(store_id, line.ingredient_id, line.unit_price)
                saved += 1
        return AdminPricesOut(saved=saved, removed=removed)

    # ---- the shared catalog ---------------------------------------------------

    def ingredients(self) -> list[AdminIngredientOut]:
        return [_ingredient_out(item) for item in self._shared()]

    def add_ingredient(self, body: AdminIngredientIn) -> AdminIngredientOut:
        return _ingredient_out(self._catalog.add_shared(_fields(body, None)))

    def update_ingredient(self, ingredient_id: int, body: AdminIngredientIn) -> AdminIngredientOut:
        current = self._shared_ingredient(ingredient_id)
        updated = self._catalog.update_shared(ingredient_id, _fields(body, current.photo_id))
        if updated is None:
            raise NotFoundError("ماده پیدا نشد")
        return _ingredient_out(updated)

    # ---- accounts -------------------------------------------------------------

    def users(self, text: str, limit: int, offset: int) -> AdminUsersOut:
        rows, total = self._accounts.search(text.strip(), limit, offset)
        return AdminUsersOut(items=[_user_out(row) for row in rows], total=total)

    def set_admin(self, acting_id: int, user_id: int, is_admin: bool) -> AdminUserOut:
        if user_id == acting_id and not is_admin:
            raise BadRequestError("نمی‌توانی دسترسی مدیر را از حساب خودت برداری")
        account = self._accounts.set_admin(user_id, is_admin)
        if account is None:
            raise NotFoundError("کاربر پیدا نشد")
        return _user_out(account)

    def delete_user(self, acting_id: int, user_id: int) -> None:
        if user_id == acting_id:
            raise BadRequestError("حساب خودت را از این‌جا نمی‌شود حذف کرد")
        if not self._accounts.delete(user_id):
            raise NotFoundError("کاربر پیدا نشد")

    # ---- helpers --------------------------------------------------------------

    def _shared(self) -> list[AdminIngredient]:
        return [item for item in self._catalog.list_ingredients() if item.owner_id is None]

    def _shared_ingredient(self, ingredient_id: int) -> AdminIngredient:
        item = self._catalog.get_ingredient(ingredient_id)
        if item is None or item.owner_id is not None:
            raise NotFoundError("ماده پیدا نشد")
        return item

    def _prices_of(self, store_id: int) -> dict[int, Decimal]:
        prices = self._stores.prices_for(store_id)
        if prices is None:
            raise NotFoundError("فروشگاه پیدا نشد")
        return {price.ingredient_id: price.unit_price for price in prices}

    def _store_out(self, store) -> AdminStoreOut:
        return AdminStoreOut(
            store_id=store.store_id,
            name=store.name,
            chain_brand=store.chain_brand,
            price_count=len(self._stores.prices_for(store.store_id) or []),
        )


def _text(value: str) -> str:
    text = value.strip()
    if not text:
        raise BadRequestError("نام را بنویس")
    return text


def _optional(value: str | None) -> str | None:
    text = (value or "").strip()
    return text or None


def _fields(body: AdminIngredientIn, photo_id: int | None) -> IngredientFields:
    return IngredientFields(
        name_fa=_text(body.name_fa),
        name_en=_optional(body.name_en),
        category=body.category,
        unit=body.unit,
        calories_per_unit=body.calories_per_unit,
        protein_per_unit=body.protein_per_unit,
        default_shelf_life_days=body.default_shelf_life_days,
        photo_id=photo_id,
    )


def _ingredient_out(item: AdminIngredient) -> AdminIngredientOut:
    return AdminIngredientOut(
        ingredient_id=item.ingredient_id,
        name_fa=item.name_fa,
        name_en=item.name_en,
        category=item.category,
        unit=item.unit,
        calories_per_unit=exact_number(item.calories_per_unit),
        protein_per_unit=exact_number(item.protein_per_unit),
        default_shelf_life_days=item.default_shelf_life_days,
        photo_id=item.photo_id,
    )


def _user_out(account: AdminAccount) -> AdminUserOut:
    return AdminUserOut(
        user_id=account.user_id,
        email=account.email,
        phone=account.phone,
        display_name=account.display_name,
        is_admin=account.is_admin,
        created_at=None if account.created_at is None else account.created_at.isoformat(),
    )
