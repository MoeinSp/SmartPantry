from pathlib import Path
from typing import Literal

from app.modules.identity.memory import MemoryAccountDirectory
from app.modules.identity.postgres import PostgresAccountDirectory
from app.modules.identity.service import IdentityService
from app.modules.catalog.memory import MemoryIngredientCatalog
from app.modules.catalog.postgres import PostgresIngredientCatalog
from app.modules.catalog.service import CatalogService
from app.modules.media.memory import MemoryPhotoStore
from app.modules.media.postgres import PostgresPhotoStore
from app.modules.media.service import MediaService
from app.modules.pantry.memory import MemoryPantryLedger
from app.modules.pantry.postgres import PostgresPantryLedger
from app.modules.pantry.service import PantryService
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
from app.seed.checks import validate_seed
from app.shopping_ports import PantryReceiver, RecipeBookSource

def build_services(
    kind: Literal["memory", "postgres"],
    database_url: str,
    media_dir: Path | None = None,
    reader=None,
) -> tuple[CatalogService, RecipeService, ShoppingService, PantryService, MediaService, VisionService, IdentityService]:
    validate_seed()
    photo_dir = media_dir or Path(__file__).resolve().parents[1] / "data" / "photos"
    if kind == "memory":
        catalog_repo = MemoryIngredientCatalog()
        recipe_repo = MemoryRecipeBook()
        store_repo = MemoryStoreDirectory()
        lines = MemoryShoppingList()
        ledger = MemoryPantryLedger()
        photos = MemoryPhotoStore()
        accounts = IdentityService(MemoryAccountDirectory())
    elif kind == "postgres":
        catalog_repo = PostgresIngredientCatalog(database_url)
        recipe_repo = PostgresRecipeBook(database_url)
        store_repo = PostgresStoreDirectory(database_url)
        lines = PostgresShoppingList(database_url)
        ledger = PostgresPantryLedger(database_url)
        photos = PostgresPhotoStore(database_url, photo_dir)
        accounts = IdentityService(PostgresAccountDirectory(database_url))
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
    )
    recipes = RecipeService(recipe_repo, catalog_repo, ledger, photos, ShoppingLowStockSink(lines))
    media = MediaService(photos)
    vision = VisionService(photos, catalog_repo, reader if reader is not None else build_reader("auto"))
    return catalog, recipes, shopping, pantry, media, vision, accounts
