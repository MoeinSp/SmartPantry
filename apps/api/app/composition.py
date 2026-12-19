from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from app.modules.identity.memory import MemoryAccountDirectory
from app.modules.identity.postgres import PostgresAccountDirectory
from app.modules.identity.phone import (
    DisabledSmsSender,
    LogSmsSender,
    MemoryPhoneCodes,
    PhoneCodes,
    PostgresPhoneCodes,
    SmsIrSender,
)
from app.modules.identity.service import IdentityService
from app.modules.identity.refresh import MemoryRefreshStore, PostgresRefreshStore, RefreshTokens
from app.shared.config import get_settings as _settings
from app.modules.identity.prefs import MemoryPrefsStore, PostgresPrefsStore, PrefsService
from app.modules.household.activity import ActivityFeed
from app.modules.household.memory import MemoryHouseholdStore
from app.modules.household.postgres import PostgresHouseholdStore
from app.modules.household.service import HouseholdService
from app.modules.catalog.memory import MemoryIngredientCatalog
from app.modules.catalog.postgres import PostgresIngredientCatalog
from app.modules.catalog.service import CatalogService
from app.modules.media.memory import MemoryPhotoStore
from app.modules.media.postgres import PostgresPhotoStore
from app.modules.media.service import MediaService
from app.modules.pantry.memory import MemoryPantryLedger
from app.modules.pantry.postgres import PostgresPantryLedger
from app.modules.pantry.service import PantryService
from app.modules.planner.memory import MemoryMealPlan
from app.modules.planner.postgres import PostgresMealPlan
from app.modules.planner.service import PlannerService
from app.modules.recipes.memory import MemoryRecipeBook
from app.modules.recipes.postgres import PostgresRecipeBook
from app.modules.recipes.service import RecipeService
from app.modules.shopping.low_stock import ShoppingLowStockSink
from app.modules.shopping.memory import MemoryStoreDirectory
from app.modules.shopping.memory_lines import MemoryShoppingList
from app.modules.shopping.postgres import PostgresStoreDirectory
from app.modules.shopping.postgres_lines import PostgresShoppingList
from app.modules.shopping.service import ShoppingService
from app.modules.vision.providers import build_reader
from app.modules.vision.service import VisionService
from app.assistant_ports import KitchenToolbox
from app.modules.assistant.models import LlmConfig, OpenAiChatModel, SwitchableChatModel
from app.modules.assistant.service import AssistantService
from app.modules.admin.service import AdminService
from app.modules.admin.contracts import AdminEnv, LlmConnection
from app.modules.admin.settings import MemorySettingsStore, PostgresSettingsStore
from app.modules.admin.usage import MemoryUsageReport, PostgresUsageReport
from app.shared.config import APP_VERSION
from app.planner_ports import PlannerRecipes, PlannerShopping
from app.seed.checks import validate_seed
from app.shopping_ports import PantryReceiver, RecipeBookSource
from app.modules.shopping.nearby import NearbyShops
from app.modules.shopping.price_sync import MemoryPriceSync, PostgresPriceSync, PriceSync


@dataclass(frozen=True)
class Services:
    catalog: CatalogService
    recipes: RecipeService
    shopping: ShoppingService
    pantry: PantryService
    media: MediaService
    vision: VisionService
    accounts: IdentityService
    planner: PlannerService
    assistant: AssistantService
    household: HouseholdService
    activity: ActivityFeed
    prefs: PrefsService
    admin: AdminService
    price_sync: PriceSync | None = None

    def __iter__(self):
        # The first seven unpack as before, for callers that predate the planner.
        return iter((self.catalog, self.recipes, self.shopping, self.pantry, self.media, self.vision, self.accounts))

def build_services(
    kind: Literal["memory", "postgres"],
    database_url: str,
    media_dir: Path | None = None,
    reader=None,
    chat_model=None,
    sms_sender=None,
    nearby: NearbyShops | None = None,
    price_fetch=None,
) -> Services:
    validate_seed()
    photo_dir = media_dir or Path(__file__).resolve().parents[1] / "data" / "photos"
    if kind == "memory":
        catalog_repo = MemoryIngredientCatalog()
        recipe_repo = MemoryRecipeBook()
        store_repo = MemoryStoreDirectory()
        lines = MemoryShoppingList()
        ledger = MemoryPantryLedger()
        photos = MemoryPhotoStore()
        account_repo = MemoryAccountDirectory()
        usage = MemoryUsageReport()
        settings_store = MemorySettingsStore()
        accounts = IdentityService(
            account_repo,
            RefreshTokens(MemoryRefreshStore(), _settings().refresh_token_days * 86400),
            PhoneCodes(MemoryPhoneCodes(), sms_sender if sms_sender is not None else _sms_sender(kind)),
        )
        meals = MemoryMealPlan()
        households = MemoryHouseholdStore()
        prefs_store = MemoryPrefsStore()
        price_store = MemoryPriceSync(store_repo, lines)
    elif kind == "postgres":
        catalog_repo = PostgresIngredientCatalog(database_url)
        recipe_repo = PostgresRecipeBook(database_url)
        store_repo = PostgresStoreDirectory(database_url)
        lines = PostgresShoppingList(database_url)
        ledger = PostgresPantryLedger(database_url)
        photos = PostgresPhotoStore(database_url, photo_dir)
        account_repo = PostgresAccountDirectory(database_url)
        usage = PostgresUsageReport(database_url)
        settings_store = PostgresSettingsStore(database_url)
        accounts = IdentityService(
            account_repo,
            RefreshTokens(PostgresRefreshStore(database_url), _settings().refresh_token_days * 86400),
            PhoneCodes(PostgresPhoneCodes(database_url), sms_sender if sms_sender is not None else _sms_sender(kind)),
        )
        meals = PostgresMealPlan(database_url)
        households = PostgresHouseholdStore(database_url)
        prefs_store = PostgresPrefsStore(database_url)
        price_store = PostgresPriceSync(database_url)
    else:
        raise ValueError(f"unknown repository {kind}")
    catalog = CatalogService(catalog_repo, photos)
    pantry = PantryService(ledger, catalog_repo, photos, ShoppingLowStockSink(lines))
    shopping = ShoppingService(
        store_repo,
        catalog_repo,
        lines,
        recipes=RecipeBookSource(recipe_repo),
        pantry=PantryReceiver(pantry),
        nearby=NearbyShops() if nearby is None else nearby,
    )
    price_sync = PriceSync(
        price_store,
        lambda: {row.ingredient_id: row.unit for row in catalog_repo.list_ingredients()},
        fetch=price_fetch,
    )
    recipes = RecipeService(recipe_repo, catalog_repo, ledger, photos, ShoppingLowStockSink(lines))
    media = MediaService(photos)
    vision = VisionService(photos, catalog_repo, reader if reader is not None else build_reader("auto"))
    planner = PlannerService(meals, PlannerRecipes(recipe_repo, recipes), PlannerShopping(shopping))
    admin = AdminService(
        account_repo, store_repo, catalog_repo, usage, settings_store, _admin_env(kind), _probe_llm
    )
    model = chat_model if chat_model is not None else SwitchableChatModel(lambda: _llm_config(admin))
    model_name = "llm" if isinstance(model, OpenAiChatModel) else "rules"
    assistant = AssistantService(model, KitchenToolbox(pantry, recipes, planner, shopping), model_name)
    household = HouseholdService(households, _display_names(accounts))
    return Services(
        catalog, recipes, shopping, pantry, media, vision, accounts, planner, assistant, household,
        ActivityFeed(), PrefsService(prefs_store), admin, price_sync,
    )


def _admin_env(kind: str) -> AdminEnv:
    settings = _settings()
    return AdminEnv(
        version=APP_VERSION,
        environment=settings.environment,
        repository=kind,
        sms_configured=bool(settings.sms_ir_api_key and settings.sms_ir_template_id),
        sms_template_id=settings.sms_ir_template_id,
        llm_base_url=settings.llm_base_url,
        llm_api_key=settings.llm_api_key,
        llm_model=settings.llm_model,
    )


def _llm_config(admin: AdminService) -> LlmConfig | None:
    connection = admin.assistant_connection()
    return None if connection is None else LlmConfig(connection.base_url, connection.api_key, connection.model)


def _probe_llm(connection: LlmConnection) -> str:
    model = OpenAiChatModel(connection.base_url, connection.api_key, connection.model, timeout=20)
    reply = model.reply([{"role": "user", "content": "سلام! فقط با یک جملهٔ کوتاه فارسی جواب بده."}], [])
    return reply.text or "(جواب خالی)"


def _sms_sender(kind: str):
    """SMS.ir when it is configured. Otherwise codes only go to the log, and
    only for the in-memory development setup: a real database without SMS.ir
    turns SMS sign-in off rather than offer codes nobody receives."""
    settings = _settings()
    if settings.sms_ir_api_key and settings.sms_ir_template_id:
        return SmsIrSender(settings.sms_ir_api_key, settings.sms_ir_template_id, settings.sms_ir_code_parameter)
    if kind == "memory" and settings.environment != "production":
        return LogSmsSender()
    return DisabledSmsSender()


def _display_names(accounts: IdentityService):
    def name(user_id: int) -> str:
        account = accounts.by_id(user_id)
        return account.display_name if account is not None else "کاربر"

    return name
