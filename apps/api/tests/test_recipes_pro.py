from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.modules.catalog.memory import MemoryIngredientCatalog
from app.modules.catalog.seed_data import BY_KEY
from app.modules.pantry.ledger import Intake
from app.modules.pantry.memory import MemoryPantryLedger
from app.modules.recipes import service as recipe_service
from app.modules.recipes.memory import MemoryRecipeBook
from app.modules.recipes.service import RecipeService
from app.modules.shopping.low_stock import ShoppingLowStockSink
from app.modules.shopping.memory_lines import MemoryShoppingList
from app.shared.errors import ConflictError, NotFoundError

USER = 4242
EGG = BY_KEY["egg"].ingredient_id
OIL = BY_KEY["vegetable oil"].ingredient_id
SALT = BY_KEY["salt"].ingredient_id
TOMATO = BY_KEY["tomato"].ingredient_id
PEPPER = BY_KEY["black pepper"].ingredient_id
NIMRU = 2  # egg 2, vegetable oil 10, salt 1 for 2 servings
OMELETTE = 1  # egg 2, tomato 1, oil 15, salt 1, black pepper 0.5 (optional)


def _setup() -> tuple[RecipeService, MemoryPantryLedger, MemoryShoppingList]:
    ledger = MemoryPantryLedger()
    lines = MemoryShoppingList()
    service = RecipeService(MemoryRecipeBook(), MemoryIngredientCatalog(), ledger, None, ShoppingLowStockSink(lines))
    return service, ledger, lines


def _stock(ledger: MemoryPantryLedger, *items: Intake) -> None:
    ledger.change(USER, lambda state: state.intake(list(items), "MANUAL"))


def _totals(ledger: MemoryPantryLedger) -> dict[int, Decimal]:
    return {row.ingredient_id: row.quantity for row in ledger.list_stocks(USER)}


def test_preview_scales_servings_and_flags_short_items() -> None:
    service, ledger, _ = _setup()
    _stock(ledger, Intake(EGG, Decimal(3)), Intake(OIL, Decimal(100)), Intake(SALT, Decimal(50)))

    ok = service.preview_cook(USER, NIMRU, None)
    assert ok.can_cook is True
    egg = next(line for line in ok.lines if line.ingredient_id == EGG)
    assert (egg.need, egg.have, egg.after, egg.status) == ("2", "3", "1", "ok")

    doubled = service.preview_cook(USER, NIMRU, 4)
    assert doubled.can_cook is False
    assert next(line for line in doubled.lines if line.ingredient_id == EGG).status == "short"
    # A preview never touches the pantry.
    assert _totals(ledger)[EGG] == Decimal(3)


def test_cook_takes_first_expiring_batch_and_undo_puts_it_back() -> None:
    service, ledger, _ = _setup()
    soon, later = date.today() + timedelta(days=2), date.today() + timedelta(days=20)
    _stock(
        ledger,
        Intake(EGG, Decimal(1), expires_on=later),
        Intake(EGG, Decimal(1), expires_on=soon),
        Intake(EGG, Decimal(1), expires_on=later + timedelta(days=1)),
        Intake(OIL, Decimal(100)),
        Intake(SALT, Decimal(50)),
    )
    before = _totals(ledger)

    event = service.cook(USER, NIMRU, None)
    assert event.can_undo is True
    assert {row.ingredient_id: row.qty for row in event.taken} == {EGG: "2", OIL: "10", SALT: "1"}
    left = [b for b in ledger.snapshot(USER).batches.values() if b.ingredient_id == EGG]
    assert [b.expires_on for b in left] == [later + timedelta(days=1)]

    undone = service.undo_cook(USER, event.event_id)
    assert undone.undone_at is not None and undone.can_undo is False
    assert _totals(ledger) == before
    dates = sorted(b.expires_on for b in ledger.snapshot(USER).batches.values() if b.ingredient_id == EGG)
    assert dates == sorted([soon, later, later + timedelta(days=1)])

    with pytest.raises(ConflictError):
        service.undo_cook(USER, event.event_id)
    with pytest.raises(NotFoundError):
        service.undo_cook(USER + 1, event.event_id)


def test_cook_is_all_or_nothing_when_a_required_item_is_short() -> None:
    service, ledger, _ = _setup()
    _stock(ledger, Intake(EGG, Decimal(1)), Intake(OIL, Decimal(100)), Intake(SALT, Decimal(50)))
    before = _totals(ledger)
    with pytest.raises(ConflictError):
        service.cook(USER, NIMRU, None)
    assert _totals(ledger) == before
    assert service.list_cooks(USER) == []


def test_optional_items_the_pantry_lacks_are_skipped() -> None:
    service, ledger, _ = _setup()
    _stock(ledger, Intake(EGG, Decimal(2)), Intake(TOMATO, Decimal(1)), Intake(OIL, Decimal(15)), Intake(SALT, Decimal(1)))

    preview = service.preview_cook(USER, OMELETTE, None)
    assert preview.can_cook is True
    assert next(line for line in preview.lines if line.ingredient_id == PEPPER).status == "skipped"

    event = service.cook(USER, OMELETTE, None)
    assert PEPPER not in {row.ingredient_id for row in event.taken}


def test_cook_that_crosses_the_threshold_opens_a_shopping_line() -> None:
    service, ledger, lines = _setup()
    _stock(ledger, Intake(EGG, Decimal(2)), Intake(OIL, Decimal(100)), Intake(SALT, Decimal(50)))
    service.cook(USER, NIMRU, None)
    assert EGG in {line.ingredient_id for line in lines.list_open(USER)}


def test_missing_items_go_to_the_shopping_list() -> None:
    service, ledger, lines = _setup()
    _stock(ledger, Intake(EGG, Decimal(1)), Intake(OIL, Decimal(100)))

    missing = {row.ingredient_id: row.qty_needed for row in service.missing(USER, OMELETTE, None)}
    assert missing == {EGG: "1", TOMATO: "1", SALT: "1"}
    with_optional = service.missing(USER, OMELETTE, None, include_optional=True)
    assert PEPPER in {row.ingredient_id for row in with_optional}

    service.add_missing_to_shopping(USER, OMELETTE, None)
    assert {line.ingredient_id for line in lines.list_open(USER)} == {EGG, TOMATO, SALT}


def test_undo_window_closes_after_a_day(monkeypatch: pytest.MonkeyPatch) -> None:
    service, ledger, _ = _setup()
    _stock(ledger, Intake(EGG, Decimal(2)), Intake(OIL, Decimal(100)), Intake(SALT, Decimal(50)))
    event = service.cook(USER, NIMRU, None)
    late = event.cooked_at + recipe_service.UNDO_WINDOW + timedelta(minutes=1)
    monkeypatch.setattr(recipe_service, "_now", lambda: late)
    assert service.list_cooks(USER)[0].can_undo is False
    with pytest.raises(ConflictError):
        service.undo_cook(USER, event.event_id)


def test_suggestions_favor_expiring_ingredients_and_penalize_recent_cooks() -> None:
    service, ledger, _ = _setup()
    _stock(
        ledger,
        Intake(EGG, Decimal(10), expires_on=date.today() + timedelta(days=1)),
        Intake(OIL, Decimal(500)),
        Intake(SALT, Decimal(100)),
    )
    first = {row.recipe_id: row for row in service.suggest(USER, limit=50)}
    assert first[NIMRU].expiring_items == 1
    assert any("انقضا" in reason for reason in first[NIMRU].reasons)

    service.cook(USER, NIMRU, None)
    after = {row.recipe_id: row for row in service.suggest(USER, limit=50)}
    assert Decimal(after[NIMRU].score) < Decimal(first[NIMRU].score)
    assert "به تازگی پخته‌ای" in after[NIMRU].reasons
