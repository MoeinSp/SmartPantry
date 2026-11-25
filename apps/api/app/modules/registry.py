from dataclasses import dataclass


@dataclass(frozen=True)
class ModuleBoundary:
    name: str
    owns: tuple[str, ...]
    depends_on: tuple[str, ...]
    responsibility: str

    def as_dict(self) -> dict:
        return {
            "name": self.name,
            "owns": list(self.owns),
            "depends_on": list(self.depends_on),
            "responsibility": self.responsibility,
        }


# depends_on is the allowed import direction. Pantry does not import Shopping:
# it calls a LowStockSink supplied by the composition root.
MODULES: tuple[ModuleBoundary, ...] = (
    ModuleBoundary(
        "identity",
        ("identity.users",),
        (),
        "Accounts and sessions.",
    ),
    ModuleBoundary(
        "catalog",
        ("catalog.ingredients",),
        (),
        "Ingredient master data.",
    ),
    ModuleBoundary(
        "media",
        ("media.photos",),
        ("identity",),
        "Stored photos. Other modules keep the photo id.",
    ),
    ModuleBoundary(
        "vision",
        (),
        ("catalog", "media"),
        "Receipt OCR and product or scene photos. Returns candidates and writes no stock.",
    ),
    ModuleBoundary(
        "pantry",
        ("pantry.stocks", "pantry.inventory_transactions", "pantry.locations", "pantry.batches", "pantry.barcodes"),
        ("identity", "catalog", "media"),
        "Storage locations, dated stock batches (FEFO), barcodes and the atomic inventory ledger.",
    ),
    ModuleBoundary(
        "recipes",
        ("recipes.recipes", "recipes.recipe_ingredients"),
        ("identity", "catalog", "pantry"),
        "Recipes and how much of each recipe the pantry already covers.",
    ),
    ModuleBoundary(
        "shopping",
        ("shopping.items", "shopping.stores", "shopping.store_prices"),
        ("identity", "catalog"),
        "Shopping lines, store prices, and the lowest full basket.",
    ),
)

_BY_NAME = {module.name: module for module in MODULES}


def public_boundary(module_name: str) -> dict:
    return _BY_NAME[module_name].as_dict()
