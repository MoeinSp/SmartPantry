"""Recipes: the shared book plus each user's own, pantry coverage, servings
scaling, nutrition, favorites/ratings/notes, undoable cooks and suggestions.

Quantities on recipe lines are stored in the ingredient's base unit for the
recipe's own servings. Scaling multiplies by servings / recipe servings.
"""

from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from app.modules.catalog import units
from app.modules.catalog.contracts import MEASURES, Ingredient, IngredientCatalog
from app.modules.media.contracts import PhotoStore
from app.modules.pantry.contracts import LowStockSink
from app.modules.pantry.engine import PantryState
from app.modules.pantry.ledger import Intake, PantryLedger, StockRow
from app.modules.recipes.contracts import CookEvent, Recipe, RecipeDraft, RecipeLine, RecipeMeta, Step
from app.modules.recipes.schemas import (
    TAGS,
    CookEventOut,
    CookLineOut,
    CookPreviewOut,
    CookTakenOut,
    MetaIn,
    MetaOut,
    MissingOut,
    NutritionOut,
    RecipeIn,
    RecipeItemOut,
    RecipeOut,
    RecipeSummaryOut,
    SharedRecipeOut,
    StepOut,
    SuggestionOut,
)
from app.shared.errors import BadRequestError, ConflictError, NotFoundError
from app.shared.numbers import exact_number

EXPIRING_DAYS = 3
UNDO_WINDOW = timedelta(hours=24)
_MILLI = Decimal("0.001")
_ANIMAL = frozenset({"meat", "seafood"})
_NOT_VEGAN = frozenset({"meat", "seafood", "dairy"})


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _today() -> date:
    return date.today()


def _num(value: Decimal | None) -> str:
    return exact_number(value) or "0"


class RecipeService:
    def __init__(
        self,
        recipes,
        catalog: IngredientCatalog,
        ledger: PantryLedger,
        photos: PhotoStore | None = None,
        shopping: LowStockSink | None = None,
    ) -> None:
        self._recipes = recipes
        self._catalog = catalog
        self._ledger = ledger
        self._photos = photos
        self._shopping = shopping

    # ---- reads -------------------------------------------------------------

    def list_recipes(
        self,
        max_cook_time_min: int | None,
        user_id: int,
        *,
        q: str | None = None,
        max_total_time_min: int | None = None,
        difficulty: str | None = None,
        tags: list[str] | None = None,
        only_available: bool = False,
        favorites: bool = False,
        mine: bool = False,
    ) -> list[RecipeSummaryOut]:
        recipes = self._recipes.list_recipes(max_cook_time_min, user_id)
        stocks = self._stocks(user_id)
        meta = self._recipes.meta_for(user_id, [r.recipe_id for r in recipes])
        needle = (q or "").strip().casefold()
        wanted = set(tags or [])
        ingredients = self._catalog_for(recipes)
        names = (
            {item_id: f"{item.name_fa} {item.name_en or ''}".casefold() for item_id, item in ingredients.items()}
            if needle
            else {}
        )
        out: list[RecipeSummaryOut] = []
        for recipe in recipes:
            if mine and recipe.owner_id is None:
                continue
            if max_total_time_min is not None and recipe.prep_time_min + recipe.cook_time_min > max_total_time_min:
                continue
            if difficulty is not None and recipe.difficulty != difficulty:
                continue
            recipe_tags = self._tags(recipe, ingredients)
            if wanted and not wanted <= set(recipe_tags):
                continue
            if needle and needle not in recipe.title.casefold() and not any(
                needle in names.get(line.ingredient_id, "") for line in recipe.lines
            ):
                continue
            summary = self._summary(recipe, stocks, meta.get(recipe.recipe_id), tags=recipe_tags)
            if only_available and summary.available_items < summary.total_needed:
                continue
            if favorites and not summary.is_favorite:
                continue
            out.append(summary)
        out.sort(key=lambda item: (-Decimal(item.match_percentage), item.title))
        return out

    def get_recipe(self, recipe_id: int, user_id: int, servings: int | None = None) -> RecipeOut:
        recipe = self._visible(recipe_id, user_id)
        target = servings or recipe.servings
        stocks = self._stocks(user_id)
        meta = self._recipes.meta_for(user_id, [recipe_id]).get(recipe_id)
        ingredients = self._ingredients(recipe)
        summary = self._summary(recipe, stocks, meta, target, tags=self._tags(recipe, ingredients))
        items: list[RecipeItemOut] = []
        for line in recipe.lines:
            ingredient = ingredients[line.ingredient_id]
            need = _scale(line.required_qty, recipe.servings, target)
            have = stocks.get(line.ingredient_id, StockRow(line.ingredient_id, Decimal(0), Decimal(0))).quantity
            items.append(
                RecipeItemOut(
                    ingredient_id=ingredient.ingredient_id,
                    name_fa=ingredient.name_fa,
                    unit=ingredient.unit,
                    required_qty=_num(need),
                    on_hand_qty=_num(have),
                    is_optional=line.is_optional,
                    is_missing=have < need,
                )
            )
        return RecipeOut(
            **summary.model_dump(),
            instructions=recipe.instructions,
            items=items,
            steps=[StepOut(position=no, body=s.body, timer_sec=s.timer_sec) for no, s in enumerate(self._steps(recipe), 1)],
            base_servings=recipe.servings,
            note=meta.note if meta else None,
            nutrition=self._nutrition(recipe, ingredients, target),
        )

    # ---- personal recipes --------------------------------------------------

    def add_recipe(self, user_id: int, body: RecipeIn) -> RecipeOut:
        recipe = self._recipes.add_recipe(user_id, self._draft(user_id, body))
        return self.get_recipe(recipe.recipe_id, user_id)

    def update_recipe(self, user_id: int, recipe_id: int, body: RecipeIn) -> RecipeOut:
        self._owned(recipe_id, user_id)
        self._recipes.update_recipe(recipe_id, self._draft(user_id, body))
        return self.get_recipe(recipe_id, user_id)

    def delete_recipe(self, user_id: int, recipe_id: int) -> None:
        self._owned(recipe_id, user_id)
        self._recipes.delete_recipe(recipe_id)

    # ---- the shared recipe book (admin panel) --------------------------------

    def list_shared(self) -> list[SharedRecipeOut]:
        rows = [recipe for recipe in self._recipes.list_recipes() if recipe.owner_id is None]
        return [
            SharedRecipeOut(
                recipe_id=recipe.recipe_id,
                title=recipe.title,
                prep_time_min=recipe.prep_time_min,
                cook_time_min=recipe.cook_time_min,
                difficulty=recipe.difficulty,
                servings=recipe.servings,
                tags=list(recipe.tags),
                ingredients=len(recipe.lines),
                steps=len(self._steps(recipe)),
            )
            for recipe in rows
        ]

    def add_shared(self, admin_id: int, body: RecipeIn) -> RecipeOut:
        recipe = self._recipes.add_shared(self._draft(None, body))
        return self.get_recipe(recipe.recipe_id, admin_id)

    def update_shared(self, admin_id: int, recipe_id: int, body: RecipeIn) -> RecipeOut:
        if self._recipes.update_shared(recipe_id, self._draft(None, body)) is None:
            raise NotFoundError("recipe not found")
        return self.get_recipe(recipe_id, admin_id)

    def delete_shared(self, recipe_id: int) -> None:
        if not self._recipes.delete_shared(recipe_id):
            raise NotFoundError("recipe not found")

    # ---- favorites, ratings and notes --------------------------------------

    def set_meta(self, user_id: int, recipe_id: int, body: MetaIn) -> MetaOut:
        self._visible(recipe_id, user_id)
        current = self._recipes.meta_for(user_id, [recipe_id]).get(recipe_id, RecipeMeta())
        sent = body.model_fields_set
        note = current.note
        if "note" in sent:
            note = (body.note or "").strip() or None
        meta = RecipeMeta(
            is_favorite=current.is_favorite if body.is_favorite is None else body.is_favorite,
            rating=body.rating if "rating" in sent else current.rating,
            note=note,
        )
        self._recipes.set_meta(user_id, recipe_id, meta)
        return MetaOut(recipe_id=recipe_id, is_favorite=meta.is_favorite, rating=meta.rating, note=meta.note)

    # ---- cooking -----------------------------------------------------------

    def preview_cook(self, user_id: int, recipe_id: int, servings: int | None) -> CookPreviewOut:
        recipe = self._visible(recipe_id, user_id)
        target = servings or recipe.servings
        stocks = self._stocks(user_id)
        ingredients = self._ingredients(recipe)
        lines: list[CookLineOut] = []
        for line in recipe.lines:
            ingredient = ingredients[line.ingredient_id]
            need = _scale(line.required_qty, recipe.servings, target)
            have = stocks[line.ingredient_id].quantity if line.ingredient_id in stocks else Decimal(0)
            if have >= need:
                status, after = "ok", have - need
            else:
                status, after = ("skipped" if line.is_optional else "short"), have
            lines.append(
                CookLineOut(
                    ingredient_id=ingredient.ingredient_id,
                    name_fa=ingredient.name_fa,
                    unit=ingredient.unit,
                    need=_num(need),
                    have=_num(have),
                    after=_num(after),
                    status=status,
                    is_optional=line.is_optional,
                )
            )
        can_cook = all(line.status != "short" for line in lines) and any(line.status == "ok" for line in lines)
        return CookPreviewOut(recipe_id=recipe_id, servings=target, can_cook=can_cook, lines=lines)

    def cook(self, user_id: int, recipe_id: int, servings: int | None) -> CookEventOut:
        """Take the scaled ingredients first-expiring-first. Optional items the pantry lacks are skipped."""
        recipe = self._visible(recipe_id, user_id)
        target = servings or recipe.servings
        crossed: list[tuple[int, Decimal]] = []

        def apply(state: PantryState) -> tuple[Intake, ...]:
            totals = state.totals()
            items: list[tuple[int, Decimal]] = []
            for line in recipe.lines:
                need = _scale(line.required_qty, recipe.servings, target)
                have = totals.get(line.ingredient_id, Decimal(0))
                if have >= need:
                    items.append((line.ingredient_id, need))
                elif not line.is_optional:
                    raise ConflictError(f"موجودی کافی نیست برای ماده {line.ingredient_id} (موجود {have}، لازم {need})")
            if not items:
                raise ConflictError("هیچ ماده‌ای برای کسر وجود ندارد")
            items.sort(key=lambda row: row[0])
            batches = dict(state.batches)
            before = {row.ingredient_id: row for row in state.stock_rows()}
            first = len(state.movements)
            state.take(items, "PHOTO_COOK", recipe_id=recipe_id, note=f"پخت {recipe.title}"[:200])
            for row in state.stock_rows():
                old = before.get(row.ingredient_id)
                if old is not None and old.quantity > old.min_threshold and row.quantity <= row.min_threshold:
                    crossed.append((row.ingredient_id, row.min_threshold))
            for ingredient_id, old in before.items():
                if ingredient_id not in state.totals() and old.quantity > old.min_threshold:
                    crossed.append((ingredient_id, old.min_threshold))
            drawn: list[Intake] = []
            for movement in state.movements[first:]:
                batch = batches.get(movement.batch_id) if movement.batch_id is not None else None
                drawn.append(
                    Intake(
                        movement.ingredient_id,
                        -movement.delta_qty,
                        batch.location_id if batch else None,
                        batch.purchased_on if batch else None,
                        batch.expires_on if batch else None,
                    )
                )
            return tuple(drawn)

        drawn = self._ledger.change(user_id, apply)
        if self._shopping is not None:
            for ingredient_id, threshold in crossed:
                self._shopping.ensure_open_line(user_id, ingredient_id, threshold * 2 if threshold > 0 else Decimal(1))
        event = self._recipes.add_cook(user_id, recipe_id, target, drawn)
        return self._event(event, {recipe_id: recipe.title})

    def undo_cook(self, user_id: int, event_id: int) -> CookEventOut:
        event = self._recipes.get_cook(event_id)
        if event is None or event.user_id != user_id:
            raise NotFoundError("cook not found")
        if event.undone_at is not None:
            raise ConflictError("این پخت قبلا برگشت داده شده است")
        if _now() - event.cooked_at > UNDO_WINDOW:
            raise ConflictError("مهلت برگرداندن این پخت تمام شده است")

        def apply(state: PantryState) -> None:
            back = [
                Intake(
                    item.ingredient_id,
                    item.qty,
                    item.location_id if item.location_id in state.locations else None,
                    item.purchased_on,
                    item.expires_on,
                )
                for item in event.items
            ]
            if back:
                state.intake(back, "MANUAL", note=f"برگرداندن پخت #{event_id}")

        self._ledger.change(user_id, apply)
        at = _now()
        self._recipes.mark_undone(event_id, at)
        undone = self._recipes.get_cook(event_id) or event
        recipe = self._recipes.get_recipe(event.recipe_id) if event.recipe_id is not None else None
        return self._event(undone, {recipe.recipe_id: recipe.title} if recipe else {})

    def list_cooks(self, user_id: int) -> list[CookEventOut]:
        events = self._recipes.list_cooks(user_id)
        titles: dict[int, str] = {}
        for event in events:
            if event.recipe_id is not None and event.recipe_id not in titles:
                recipe = self._recipes.get_recipe(event.recipe_id)
                if recipe is not None:
                    titles[recipe.recipe_id] = recipe.title
        return [self._event(event, titles) for event in events]

    # ---- shopping ------------------------------------------------------------

    def missing(self, user_id: int, recipe_id: int, servings: int | None, include_optional: bool = False) -> list[MissingOut]:
        recipe = self._visible(recipe_id, user_id)
        target = servings or recipe.servings
        stocks = self._stocks(user_id)
        ingredients = self._ingredients(recipe)
        out: list[MissingOut] = []
        for line in recipe.lines:
            if line.is_optional and not include_optional:
                continue
            need = _scale(line.required_qty, recipe.servings, target)
            have = stocks[line.ingredient_id].quantity if line.ingredient_id in stocks else Decimal(0)
            if have < need:
                ingredient = ingredients[line.ingredient_id]
                out.append(
                    MissingOut(
                        ingredient_id=ingredient.ingredient_id,
                        name_fa=ingredient.name_fa,
                        unit=ingredient.unit,
                        qty_needed=_num(need - have),
                    )
                )
        return out

    def add_missing_to_shopping(
        self, user_id: int, recipe_id: int, servings: int | None, include_optional: bool = False
    ) -> list[MissingOut]:
        if self._shopping is None:
            raise BadRequestError("shopping list is not available")
        rows = self.missing(user_id, recipe_id, servings, include_optional)
        for row in rows:
            self._shopping.ensure_open_line(user_id, row.ingredient_id, Decimal(row.qty_needed))
        return rows

    # ---- suggestions -------------------------------------------------------

    def suggest(self, user_id: int, limit: int = 10) -> list[SuggestionOut]:
        """Rank by pantry coverage, ingredients close to expiry, and the user's history.

        score = 60% coverage + 10 per expiring ingredient used (max 30)
              + favorite 10 + rating 2 per star + 3 per recent cook (max 9)
              - 15 when cooked in the last two days (to keep variety)
        """
        recipes = self._recipes.list_recipes(None, user_id)
        stocks = self._stocks(user_id)
        meta = self._recipes.meta_for(user_id, [r.recipe_id for r in recipes])
        now = _now()
        recent: dict[int, int] = {}
        last: dict[int, datetime] = {}
        for event in self._recipes.list_cooks(user_id):
            if event.undone_at is not None or event.recipe_id is None:
                continue
            if now - event.cooked_at <= timedelta(days=30):
                recent[event.recipe_id] = recent.get(event.recipe_id, 0) + 1
            last.setdefault(event.recipe_id, event.cooked_at)
        ingredients = self._catalog_for(recipes)
        ranked: list[SuggestionOut] = []
        for recipe in recipes:
            summary = self._summary(recipe, stocks, meta.get(recipe.recipe_id), tags=self._tags(recipe, ingredients))
            if summary.available_items == 0:
                continue
            reasons: list[str] = []
            score = Decimal(summary.match_percentage) * Decimal("0.6")
            if summary.available_items == summary.total_needed:
                reasons.append("همهٔ مواد لازم را داری")
            else:
                reasons.append(f"{summary.available_items} از {summary.total_needed} ماده را داری")
            if summary.expiring_items:
                score += min(30, 10 * summary.expiring_items)
                reasons.append(f"{summary.expiring_items} مادهٔ رو به انقضا را مصرف می‌کند")
            if summary.is_favorite:
                score += 10
                reasons.append("جزو علاقه‌مندی‌های توست")
            if summary.rating:
                score += 2 * summary.rating
            times = recent.get(recipe.recipe_id, 0)
            if times:
                score += min(9, 3 * times)
            cooked = last.get(recipe.recipe_id)
            if cooked is not None and now - cooked <= timedelta(days=2):
                score -= 15
                reasons.append("به تازگی پخته‌ای")
            ranked.append(
                SuggestionOut(
                    **summary.model_dump(),
                    score=_num(score.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)),
                    reasons=reasons,
                )
            )
        ranked.sort(key=lambda item: (-Decimal(item.score), item.title))
        return ranked[:limit]

    # ---- helpers -------------------------------------------------------------

    def _visible(self, recipe_id: int, user_id: int) -> Recipe:
        recipe = self._recipes.get_recipe(recipe_id)
        if recipe is None or (recipe.owner_id is not None and recipe.owner_id != user_id):
            raise NotFoundError("recipe not found")
        return recipe

    def _owned(self, recipe_id: int, user_id: int) -> Recipe:
        recipe = self._visible(recipe_id, user_id)
        if recipe.owner_id is None:
            raise BadRequestError("only your own recipes can be changed")
        return recipe

    def _stocks(self, user_id: int) -> dict[int, StockRow]:
        return {row.ingredient_id: row for row in self._ledger.list_stocks(user_id)}

    def _ingredients(self, recipe: Recipe) -> dict[int, Ingredient]:
        found = self._catalog.get_ingredients([line.ingredient_id for line in recipe.lines])
        for line in recipe.lines:
            if line.ingredient_id not in found:
                raise NotFoundError("recipe ingredient is missing from the catalog")
        return found

    def _steps(self, recipe: Recipe) -> tuple[Step, ...]:
        if recipe.steps:
            return recipe.steps
        # Shared recipes keep one paragraph; split it into sentences for cooking mode.
        parts = [part.strip() for part in recipe.instructions.replace("\n", ".").split(".")]
        return tuple(Step(part + ".") for part in parts if part)

    def _catalog_for(self, recipes: list[Recipe]) -> dict[int, Ingredient]:
        """Every ingredient the recipes use, in one catalog read."""
        return self._catalog.get_ingredients(sorted({line.ingredient_id for recipe in recipes for line in recipe.lines}))

    def _tags(self, recipe: Recipe, ingredients: dict[int, Ingredient] | None = None) -> list[str]:
        if recipe.owner_id is not None:
            return list(recipe.tags)
        found = set(recipe.tags)
        if recipe.prep_time_min + recipe.cook_time_min <= 15:
            found.add("quick")
        if ingredients is None:
            ingredients = self._catalog_for([recipe])
        used = [ingredients[line.ingredient_id] for line in recipe.lines if line.ingredient_id in ingredients]
        categories = {item.category for item in used}
        if not categories & _ANIMAL:
            found.add("vegetarian")
            if not categories & _NOT_VEGAN and "egg" not in {(item.name_en or "") for item in used}:
                found.add("vegan")
        return [tag for tag in TAGS if tag in found]

    def _summary(
        self,
        recipe: Recipe,
        stocks: dict[int, StockRow],
        meta: RecipeMeta | None,
        servings: int | None = None,
        tags: list[str] | None = None,
    ) -> RecipeSummaryOut:
        target = servings or recipe.servings
        required = [line for line in recipe.lines if not line.is_optional]
        soon = _today() + timedelta(days=EXPIRING_DAYS)
        available = 0
        expiring = 0
        for line in required:
            row = stocks.get(line.ingredient_id)
            if row is None:
                continue
            if row.quantity >= _scale(line.required_qty, recipe.servings, target):
                available += 1
            if row.quantity > 0 and row.expires_on is not None and row.expires_on <= soon:
                expiring += 1
        total = len(required)
        percentage = (
            (Decimal(available) / Decimal(total) * Decimal(100)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
            if total
            else Decimal(0)
        )
        return RecipeSummaryOut(
            recipe_id=recipe.recipe_id,
            title=recipe.title,
            prep_time_min=recipe.prep_time_min,
            cook_time_min=recipe.cook_time_min,
            difficulty=recipe.difficulty,
            match_percentage=_num(percentage),
            available_items=available,
            total_needed=total,
            servings=target,
            tags=tags if tags is not None else self._tags(recipe),
            is_custom=recipe.owner_id is not None,
            is_favorite=bool(meta and meta.is_favorite),
            rating=meta.rating if meta else None,
            photo_id=recipe.photo_id,
            expiring_items=expiring,
        )

    def _nutrition(self, recipe: Recipe, ingredients: dict[int, Ingredient], servings: int) -> NutritionOut:
        calories = Decimal(0)
        protein = Decimal(0)
        has_protein = False
        complete = True
        for line in recipe.lines:
            if line.is_optional:
                continue
            item = ingredients[line.ingredient_id]
            qty = _scale(line.required_qty, recipe.servings, servings)
            if item.calories_per_unit is None:
                complete = False
            else:
                calories += item.calories_per_unit * qty
            if item.protein_per_unit is not None:
                has_protein = True
                protein += item.protein_per_unit * qty
        whole = Decimal(1)
        return NutritionOut(
            calories=_num(calories.quantize(whole, rounding=ROUND_HALF_UP)),
            calories_per_serving=_num((calories / servings).quantize(whole, rounding=ROUND_HALF_UP)),
            protein=_num(protein.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)) if has_protein else None,
            protein_per_serving=(
                _num((protein / servings).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)) if has_protein else None
            ),
            complete=complete,
        )

    def _event(self, event: CookEvent, titles: dict[int, str]) -> CookEventOut:
        ingredients = self._catalog.get_ingredients([item.ingredient_id for item in event.items])
        totals: dict[int, Decimal] = {}
        for item in event.items:
            totals[item.ingredient_id] = totals.get(item.ingredient_id, Decimal(0)) + item.qty
        taken = [
            CookTakenOut(
                ingredient_id=item_id,
                name_fa=ingredients[item_id].name_fa if item_id in ingredients else str(item_id),
                unit=ingredients[item_id].unit if item_id in ingredients else "",
                qty=_num(qty),
            )
            for item_id, qty in totals.items()
        ]
        return CookEventOut(
            event_id=event.event_id,
            recipe_id=event.recipe_id,
            title=titles.get(event.recipe_id) if event.recipe_id is not None else None,
            servings=event.servings,
            cooked_at=event.cooked_at,
            undone_at=event.undone_at,
            can_undo=event.undone_at is None and _now() - event.cooked_at <= UNDO_WINDOW,
            taken=taken,
        )

    def _draft(self, user_id: int | None, body: RecipeIn) -> RecipeDraft:
        """user_id None builds a shared recipe: shared ingredients only, no photo."""
        title = body.title.strip()
        if not title:
            raise BadRequestError("title is required")
        for tag in body.tags:
            if tag not in TAGS:
                raise BadRequestError(f"unknown tag {tag}")
        if body.photo_id is not None:
            photo = self._photos.get(body.photo_id) if self._photos is not None and user_id is not None else None
            if photo is None or photo.user_id != user_id:
                raise NotFoundError("photo not found")
        steps = tuple(Step(step.body.strip(), step.timer_sec) for step in body.steps if step.body.strip())
        if not steps:
            raise BadRequestError("at least one step is required")
        ingredients = self._catalog.get_ingredients([item.ingredient_id for item in body.items])
        lines: list[RecipeLine] = []
        seen: set[int] = set()
        for item in body.items:
            ingredient = ingredients.get(item.ingredient_id)
            if ingredient is None or (ingredient.owner_id is not None and ingredient.owner_id != user_id):
                raise BadRequestError(f"unknown ingredient {item.ingredient_id}")
            if item.ingredient_id in seen:
                raise BadRequestError("duplicate ingredient in recipe")
            seen.add(item.ingredient_id)
            qty = _positive(item.qty)
            unit = item.unit or ingredient.unit
            if unit not in MEASURES:
                raise BadRequestError("unknown unit")
            base = units.to_base(qty, unit, ingredient.unit, self._catalog.conversions(ingredient.ingredient_id))
            if base is None:
                raise BadRequestError(f"no conversion from {unit} to {ingredient.unit} for {ingredient.name_fa}")
            if base <= 0:
                raise BadRequestError("quantity is too small")
            lines.append(RecipeLine(ingredient.ingredient_id, base, item.is_optional))
        if not any(not line.is_optional for line in lines):
            raise BadRequestError("a recipe needs at least one required ingredient")
        return RecipeDraft(
            title=title,
            prep_time_min=body.prep_time_min,
            cook_time_min=body.cook_time_min,
            difficulty=body.difficulty,
            servings=body.servings,
            photo_id=body.photo_id,
            steps=steps,
            tags=tuple(tag for tag in TAGS if tag in set(body.tags)),
            lines=tuple(lines),
        )


def _scale(qty: Decimal, base: int, target: int) -> Decimal:
    if base == target:
        return qty
    return (qty * Decimal(target) / Decimal(base)).quantize(_MILLI, rounding=ROUND_HALF_UP)


def _positive(text: str) -> Decimal:
    try:
        value = Decimal(text)
    except InvalidOperation as exc:
        raise BadRequestError("quantity must be a number") from exc
    if not value.is_finite() or value <= 0:
        raise BadRequestError("quantity must be positive")
    return value
