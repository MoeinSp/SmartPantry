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
        "household",
        ("household.households", "household.members", "household.invites"),
        ("identity",),
        "Households, members with roles (owner, member, read-only guest) and invite codes.",
    ),
    ModuleBoundary(
        "media",
        ("media.photos",),
        ("identity",),
        "Stored photos. Other modules keep the photo id.",
    ),
    ModuleBoundary(
        "catalog",
        ("catalog.ingredients", "catalog.unit_conversions"),
        ("media",),
        "Ingredient master data, users' custom ingredients, unit conversions and basic nutrition.",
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
        (
            "recipes.recipes",
            "recipes.recipe_ingredients",
            "recipes.recipe_steps",
            "recipes.recipe_tags",
            "recipes.recipe_user_meta",
            "recipes.cook_events",
            "recipes.cook_event_items",
        ),
        ("identity", "catalog", "media", "pantry"),
        "Recipes, personal recipes, favorites and ratings, pantry coverage, undoable cooks and suggestions.",
    ),
    ModuleBoundary(
        "shopping",
        (
            "shopping.lists",
            "shopping.items",
            "shopping.list_plans",
            "shopping.stores",
            "shopping.store_prices",
            "shopping.purchases",
            "shopping.purchase_items",
            "shopping.budgets",
        ),
        ("identity", "catalog"),
        "Shopping lists, planned recipes, store prices and baskets, purchases with prices paid, and the budget.",
    ),
    ModuleBoundary(
        "planner",
        ("planner.meal_entries",),
        ("identity",),
        "Weekly meal plan. Reads recipes and fills shopping lists through ports from the composition root.",
    ),
    ModuleBoundary(
        "assistant",
        (),
        ("identity",),
        "Chat assistant. Uses the app only through a toolbox from the composition root; every change waits for the user's confirmation.",
    ),
    ModuleBoundary(
        "admin",
        (),
        (),
        "Admin panel for accounts marked is_admin: users, the shared catalog, stores and prices, and usage counts. "
        "Writes through the owning modules' repositories, passed in by the composition root.",
    ),
)

_BY_NAME = {module.name: module for module in MODULES}


def public_boundary(module_name: str) -> dict:
    return _BY_NAME[module_name].as_dict()
