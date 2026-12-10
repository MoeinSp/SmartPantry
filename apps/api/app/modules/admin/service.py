"""The admin panel's rules. Every route checks is_admin before it gets here."""

import re
import socket
import ssl
import time
from datetime import UTC, datetime
from decimal import Decimal
from urllib.parse import urlparse

from app.modules.admin.contracts import (
    AccountAdmin,
    AdminAccount,
    AdminEnv,
    AdminIngredient,
    CatalogAdmin,
    IngredientFields,
    LlmConnection,
    LlmProbe,
    SettingsStore,
    StoreAdmin,
    UsageReport,
)
from app.modules.admin.schemas import (
    AdminAssistantIn,
    AdminAssistantOut,
    AdminAssistantTestOut,
    AdminIngredientIn,
    AdminIngredientOut,
    AdminOverviewOut,
    AdminPriceRowOut,
    AdminPricesIn,
    AdminPricesOut,
    AdminStoreIn,
    AdminStoreOut,
    AdminSystemOut,
    AdminUserOut,
    AdminUsersOut,
)
from app.shared.errors import BadRequestError, ForbiddenError, NotFoundError
from app.shared.numbers import exact_number


_STARTED = time.monotonic()
_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_MOBILE = re.compile(r"(?:\+98|0098|98|0)?(9\d{9})")
# Keys in the settings store.
_MODE, _URL, _KEY, _MODEL = "assistant.mode", "assistant.base_url", "assistant.api_key", "assistant.model"


class AdminService:
    def __init__(
        self,
        accounts: AccountAdmin,
        stores: StoreAdmin,
        catalog: CatalogAdmin,
        usage: UsageReport,
        settings: SettingsStore | None = None,
        env: AdminEnv | None = None,
        probe: LlmProbe | None = None,
    ) -> None:
        self._accounts = accounts
        self._stores = stores
        self._catalog = catalog
        self._usage = usage
        self._settings = settings
        self._env = env or AdminEnv()
        self._probe = probe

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

    def users(self, text: str, limit: int, offset: int, admins_only: bool = False) -> AdminUsersOut:
        rows, total = self._accounts.search(_needle(text), limit, offset, admins_only)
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

    # ---- the assistant's model ----------------------------------------------------

    def assistant_connection(self) -> LlmConnection | None:
        """What the assistant should talk to now: the panel's choice, else the deploy's env."""
        saved = self._saved()
        mode = saved.get(_MODE)
        if mode == "rules":
            return None
        if mode == "llm":
            url, key, model = saved.get(_URL), saved.get(_KEY), saved.get(_MODEL)
            return LlmConnection(url, key, model) if url and key and model else None
        env = self._env
        if env.llm_base_url and env.llm_api_key:
            return LlmConnection(env.llm_base_url, env.llm_api_key, env.llm_model)
        return None

    def assistant(self) -> AdminAssistantOut:
        saved = self._saved()
        mode = saved.get(_MODE)
        if mode in ("rules", "llm"):
            source, url, key, model = "panel", saved.get(_URL), saved.get(_KEY), saved.get(_MODEL)
        elif self._env.llm_base_url and self._env.llm_api_key:
            source, url, key, model = "env", self._env.llm_base_url, self._env.llm_api_key, self._env.llm_model
        else:
            source, url, key, model = "none", None, None, None
        return AdminAssistantOut(
            mode="llm" if self.assistant_connection() is not None else "rules",
            source=source,
            base_url=url,
            model=model,
            key_set=bool(key),
            key_hint=_hint(key),
        )

    def set_assistant(self, body: AdminAssistantIn) -> AdminAssistantOut:
        store = self._store()
        if body.mode == "env":
            store.write({_MODE: None, _URL: None, _KEY: None, _MODEL: None})
            return self.assistant()
        values: dict[str, str | None] = {_MODE: body.mode}
        if body.base_url is not None:
            values[_URL] = _endpoint(body.base_url) if body.base_url.strip() else None
        if body.model is not None:
            values[_MODEL] = body.model.strip() or None
        if body.api_key is not None:
            values[_KEY] = body.api_key.strip() or None
        if body.mode == "llm":
            merged = {**self._saved(), **values}
            if not merged.get(_URL) or not merged.get(_MODEL) or not merged.get(_KEY):
                raise BadRequestError("برای وصل کردن مدل، آدرس، نام مدل و کلید لازم است")
        store.write(values)
        return self.assistant()

    def test_assistant(self, body: AdminAssistantIn) -> AdminAssistantTestOut:
        """Try a connection before saving it. Blank fields use what is saved now."""
        if self._probe is None:
            raise BadRequestError("آزمایش اتصال در این نسخه نیست")
        current = self.assistant_connection()
        saved = self._saved()
        url = (body.base_url or "").strip() or saved.get(_URL) or (current.base_url if current else None)
        model = (body.model or "").strip() or saved.get(_MODEL) or (current.model if current else None)
        key = (body.api_key or "").strip() or saved.get(_KEY) or (current.api_key if current else None)
        if not url or not model or not key:
            raise BadRequestError("آدرس، نام مدل و کلید را وارد کن")
        started = time.monotonic()
        try:
            reply = self._probe(LlmConnection(_endpoint(url), key, model))
        except Exception as exc:  # noqa: BLE001 - the panel shows why it failed
            return AdminAssistantTestOut(ok=False, message=_failure(exc), elapsed_ms=_ms(started))
        return AdminAssistantTestOut(ok=True, message="اتصال برقرار است", reply=reply[:300], elapsed_ms=_ms(started))

    # ---- system ---------------------------------------------------------------------

    def system(self) -> AdminSystemOut:
        try:
            report = self._usage.system()
        except Exception:  # noqa: BLE001 - the page still shows what it can
            report = {"database": "error"}
        env = self._env
        return AdminSystemOut(
            version=env.version,
            environment=env.environment,
            repository=env.repository,
            database=str(report.get("database", "error")),
            postgres=report.get("postgres"),
            migration=report.get("migration"),
            db_bytes=int(report.get("db_bytes") or 0),
            connections=int(report.get("connections") or 0),
            uptime_sec=int(time.monotonic() - _STARTED),
            server_time=datetime.now(UTC),
            sms_configured=env.sms_configured,
            sms_template_id=env.sms_template_id,
            sms_day=int(report.get("sms_day") or 0),
            phone_users=int(report.get("phone_users") or 0),
            assistant_mode="llm" if self.assistant_connection() is not None else "rules",
        )

    def _saved(self) -> dict[str, str]:
        return self._settings.read() if self._settings is not None else {}

    def _store(self) -> SettingsStore:
        if self._settings is None:
            raise BadRequestError("تنظیمات در این نسخه ذخیره نمی‌شود")
        return self._settings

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


def _needle(text: str) -> str:
    """A mobile number in any common form becomes 9xxxxxxxxx, which every stored form contains."""
    clean = text.strip().translate(_DIGITS)
    compact = re.sub(r"[\s\-()]", "", clean)
    match = _MOBILE.fullmatch(compact)
    return match.group(1) if match else clean


def _hint(key: str | None) -> str | None:
    if not key:
        return None
    return "…" + key[-4:] if len(key) > 8 else "…"


def _endpoint(url: str) -> str:
    clean = url.strip().rstrip("/")
    if clean.endswith("/chat/completions"):
        clean = clean[: -len("/chat/completions")]
    parsed = urlparse(clean)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise BadRequestError("آدرس باید با http:// یا https:// شروع شود")
    return clean


def _failure(exc: Exception) -> str:
    code = getattr(exc, "code", None)
    if code in (401, 403):
        return "کلید پذیرفته نشد (خطای " + str(code) + ")"
    if code == 404:
        return "آدرس یا نام مدل پیدا نشد (خطای ۴۰۴)"
    if code == 429:
        return "سقف درخواست یا اعتبار حساب تمام شده (خطای ۴۲۹)"
    if isinstance(code, int):
        return f"سرویس خطا داد ({code})"
    reason = getattr(exc, "reason", exc)
    if isinstance(reason, TimeoutError) or "timed out" in str(reason):
        return "جوابی نیامد؛ احتمالاً سرور به این آدرس دسترسی ندارد"
    if isinstance(reason, ConnectionRefusedError):
        return "سرویس در این آدرس اتصال را نپذیرفت؛ آدرس یا پورت را بررسی کن"
    if isinstance(reason, socket.gaierror):
        return "این آدرس پیدا نشد؛ نام دامنه را بررسی کن"
    if isinstance(reason, ssl.SSLError):
        return "گواهی امنیتی (SSL) سرویس پذیرفته نشد"
    if isinstance(exc, RuntimeError):
        return "سرویس جواب داد ولی جوابش شبیه OpenAI نبود؛ آدرس را بررسی کن"
    return "وصل نشد: " + (str(reason) or type(exc).__name__)[:160]


def _ms(started: float) -> int:
    return int((time.monotonic() - started) * 1000)
