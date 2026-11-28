"""The assistant's toolbox: the app's own services, exposed as tools.

Only the composition root imports this file. Read tools return plain data.
Write tools are listed with ``writes=True``; the assistant turns those into
proposals and runs them only after the user confirms.
"""

from typing import Any

from app.modules.assistant.contracts import ToolSpec
from app.modules.pantry.service import PantryService
from app.modules.planner.schemas import AutoFillIn, ToShoppingIn
from app.modules.planner.service import PlannerService, jalali_label, week_start
from app.modules.recipes.service import RecipeService
from app.modules.shopping.schemas import ListIn, PlanIn
from app.modules.shopping.service import ShoppingService
from app.shared.errors import BadRequestError

_SLOTS = {"type": "array", "items": {"type": "string", "enum": ["breakfast", "lunch", "dinner", "snack"]}}
_SLOT_FA = {"breakfast": "صبحانه", "lunch": "ناهار", "dinner": "شام", "snack": "میان‌وعده"}
_PARTY_RECIPES = 3


def _int(value: Any, default: int, low: int, high: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return default
    return max(low, min(high, number))


def _slots(value: Any) -> list[str]:
    if not isinstance(value, list):
        return ["lunch", "dinner"]
    picked = [slot for slot in value if slot in _SLOT_FA]
    return picked or ["lunch", "dinner"]


class KitchenToolbox:
    def __init__(
        self,
        pantry: PantryService,
        recipes: RecipeService,
        planner: PlannerService,
        shopping: ShoppingService,
    ) -> None:
        self._pantry = pantry
        self._recipes = recipes
        self._planner = planner
        self._shopping = shopping

    def specs(self) -> list[ToolSpec]:
        return [
            ToolSpec(
                "list_pantry",
                "موجودی فعلی کاربر: نام ماده، مقدار، واحد و وضعیت (کم، نزدیک انقضا).",
                {"type": "object", "properties": {}},
                writes=False,
            ),
            ToolSpec(
                "suggest_recipes",
                "دستورهای پیشنهادی بر اساس موجودی، مواد نزدیک انقضا و سابقهٔ کاربر.",
                {"type": "object", "properties": {"limit": {"type": "integer", "minimum": 1, "maximum": 10}}},
                writes=False,
            ),
            ToolSpec(
                "get_week",
                "برنامهٔ غذایی هفتهٔ جاری (شنبه تا جمعه).",
                {"type": "object", "properties": {}},
                writes=False,
            ),
            ToolSpec(
                "plan_week",
                "وعده‌های خالی هفتهٔ جاری را با دستورهای پیشنهادی پر می‌کند. نیاز به تأیید کاربر دارد.",
                {
                    "type": "object",
                    "properties": {"slots": _SLOTS, "servings": {"type": "integer", "minimum": 1, "maximum": 50}},
                },
                writes=True,
                label="چیدن برنامهٔ هفته",
            ),
            ToolSpec(
                "week_to_shopping",
                "از برنامهٔ هفتهٔ جاری یک لیست خرید هفتگی می‌سازد. نیاز به تأیید کاربر دارد.",
                {"type": "object", "properties": {}},
                writes=True,
                label="لیست خرید هفته",
            ),
            ToolSpec(
                "party_shopping_list",
                "برای مهمانی با تعداد نفرات مشخص، چند دستور انتخاب و لیست خرید مهمانی می‌سازد. نیاز به تأیید کاربر دارد.",
                {
                    "type": "object",
                    "properties": {
                        "guests": {"type": "integer", "minimum": 1, "maximum": 50},
                        "recipe_ids": {"type": "array", "items": {"type": "integer"}},
                    },
                    "required": ["guests"],
                },
                writes=True,
                label="لیست خرید مهمانی",
            ),
        ]

    # ---- running -----------------------------------------------------------

    def run(self, user_id: int, name: str, args: dict[str, Any]) -> dict[str, Any]:
        if name == "list_pantry":
            rows = self._pantry.list_stocks(user_id)
            return {
                "stocks": [
                    {"name": row.name_fa, "quantity": row.quantity, "unit": row.unit, "status": row.status}
                    for row in rows
                ]
            }
        if name == "suggest_recipes":
            limit = _int(args.get("limit"), 5, 1, 10)
            return {
                "recipes": [
                    {"recipe_id": row.recipe_id, "title": row.title, "match": row.match_percentage, "reasons": row.reasons}
                    for row in self._recipes.suggest(user_id, limit)
                ]
            }
        if name == "get_week":
            week = self._planner.week(user_id)
            return {
                "meal_count": week.meal_count,
                "days": [
                    {"day": day.jalali, "meals": [f"{_SLOT_FA.get(e.slot, e.slot)}: {e.title}" for e in day.entries]}
                    for day in week.days
                ],
            }
        if name == "plan_week":
            week = self._planner.autofill(
                user_id, AutoFillIn(slots=_slots(args.get("slots")), servings=_int(args.get("servings"), 2, 1, 50))
            )
            return {"meal_count": week.meal_count, "start": week.start.isoformat()}
        if name == "week_to_shopping":
            sent = self._planner.to_shopping(user_id, ToShoppingIn())
            return {"list_id": sent.list_id, "list_name": sent.list_name, "added": sent.added}
        if name == "party_shopping_list":
            return self._party(user_id, args)
        raise BadRequestError("ابزار ناشناخته")

    def describe(self, user_id: int, name: str, args: dict[str, Any]) -> str:
        if name == "plan_week":
            slots = "، ".join(_SLOT_FA[slot] for slot in _slots(args.get("slots")))
            servings = _int(args.get("servings"), 2, 1, 50)
            start = week_start(_today())
            return f"وعده‌های خالی هفتهٔ {jalali_label(start)} ({slots}) برای {servings} نفر با دستورهای پیشنهادی پر شود"
        if name == "week_to_shopping":
            week = self._planner.week(user_id)
            if week.meal_count == 0:
                raise BadRequestError("برنامهٔ این هفته خالی است")
            return f"از {week.meal_count} وعدهٔ این هفته یک لیست خرید هفتگی ساخته شود"
        if name == "party_shopping_list":
            guests = _int(args.get("guests"), 8, 1, 50)
            titles = [title for _, title in self._party_recipes(user_id, args)]
            if not titles:
                raise BadRequestError("دستوری برای مهمانی پیدا نشد")
            return f"لیست خرید مهمانی {guests} نفره با {'، '.join(titles)} ساخته شود"
        raise BadRequestError("ابزار ناشناخته")

    # ---- party -------------------------------------------------------------

    def _party_recipes(self, user_id: int, args: dict[str, Any]) -> list[tuple[int, str]]:
        wanted = args.get("recipe_ids")
        if isinstance(wanted, list) and wanted:
            picked = []
            for value in wanted[:_PARTY_RECIPES]:
                recipe_id = _int(value, 0, 0, 10**9)
                recipe = self._recipes.get_recipe(recipe_id, user_id)
                picked.append((recipe.recipe_id, recipe.title))
            return picked
        return [(row.recipe_id, row.title) for row in self._recipes.suggest(user_id, _PARTY_RECIPES)]

    def _party(self, user_id: int, args: dict[str, Any]) -> dict[str, Any]:
        guests = _int(args.get("guests"), 8, 1, 50)
        recipes = self._party_recipes(user_id, args)
        if not recipes:
            raise BadRequestError("دستوری برای مهمانی پیدا نشد")
        made = self._shopping.create_list(user_id, ListIn(name=f"مهمانی {guests} نفره", kind="party"))
        for recipe_id, _ in recipes:
            self._shopping.plan_recipe(user_id, made.list_id, PlanIn(recipe_id=recipe_id, servings=guests))
        filled = self._shopping.fill(user_id, made.list_id)
        return {"list_id": made.list_id, "list_name": made.name, "added": filled.added, "recipes": [t for _, t in recipes]}


def _today():
    from datetime import date

    return date.today()
