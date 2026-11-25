from datetime import date, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient

from app.modules.catalog.seed_data import BY_KEY
from app.modules.pantry.engine import PantryState
from app.modules.pantry.memory import MemoryPantryLedger
from app.modules.pantry.ledger import Intake
from tests.support import signed_in_client

EGG = BY_KEY["egg"].ingredient_id
TOMATO = BY_KEY["tomato"].ingredient_id


def _stock(client: TestClient, ingredient_id: int) -> dict:
    return next(row for row in client.get("/api/pantry/stocks").json() if row["ingredient_id"] == ingredient_id)


def _assert_ledger_matches_stock(client: TestClient, start: dict[int, Decimal]) -> None:
    """The invariant: stock now == stock at start + every ledger delta since."""
    totals = dict(start)
    for row in client.get("/api/pantry/transactions").json():
        totals[row["ingredient_id"]] = totals.get(row["ingredient_id"], Decimal(0)) + Decimal(row["delta_qty"])
    stocks = {row["ingredient_id"]: Decimal(row["quantity"]) for row in client.get("/api/pantry/stocks").json()}
    batches: dict[int, Decimal] = {}
    for batch in client.get("/api/pantry/batches").json():
        batches[batch["ingredient_id"]] = batches.get(batch["ingredient_id"], Decimal(0)) + Decimal(batch["quantity"])
    for ingredient_id, total in totals.items():
        assert stocks.get(ingredient_id, Decimal(0)) == total, ingredient_id
        assert batches.get(ingredient_id, Decimal(0)) == total, ingredient_id


def _start(client: TestClient) -> dict[int, Decimal]:
    return {row["ingredient_id"]: Decimal(row["quantity"]) for row in client.get("/api/pantry/stocks").json()}


def test_new_users_get_default_locations_and_custom_ones_work() -> None:
    client = signed_in_client()
    kinds = [row["kind"] for row in client.get("/api/pantry/locations").json()]
    assert kinds == ["fridge", "freezer", "cabinet"]

    made = client.post("/api/pantry/locations", json={"name": "انباری", "kind": "custom"})
    assert made.status_code == 201
    assert client.post("/api/pantry/locations", json={"name": "انباری"}).status_code == 409
    renamed = client.patch(f"/api/pantry/locations/{made.json()['location_id']}", json={"name": "زیرزمین"})
    assert renamed.json()["name"] == "زیرزمین"
    assert client.delete(f"/api/pantry/locations/{made.json()['location_id']}").status_code == 204


def test_cooking_takes_the_soonest_expiring_batch_first() -> None:
    client = signed_in_client()
    start = _start(client)
    soon = date.today() + timedelta(days=2)
    later = date.today() + timedelta(days=9)
    added = client.post(
        "/api/pantry/restocks",
        json={"reason": "MANUAL", "items": [{"ingredient_id": TOMATO, "qty": "3", "expires_on": later.isoformat()}]},
    )
    assert added.status_code == 200
    client.post(
        "/api/pantry/restocks",
        json={"reason": "MANUAL", "items": [{"ingredient_id": TOMATO, "qty": "2", "expires_on": soon.isoformat()}]},
    )
    assert _stock(client, TOMATO)["quantity"] == "9"
    assert _stock(client, TOMATO)["expires_on"] == soon.isoformat()
    assert _stock(client, TOMATO)["status"] == "expiring"

    cooked = client.post("/api/pantry/cooks", json={"items": [{"ingredient_id": TOMATO, "qty": "3"}]})
    assert cooked.status_code == 200
    left = {b["expires_on"]: b["quantity"] for b in client.get(f"/api/pantry/batches?ingredient_id={TOMATO}").json()}
    # 2 from the soon batch, then 1 more from the next in FEFO order (later), undated last.
    assert soon.isoformat() not in left
    assert left[later.isoformat()] == "2"
    assert left[None] == "4"
    _assert_ledger_matches_stock(client, start)


def test_waste_is_recorded_and_counted() -> None:
    client = signed_in_client()
    start = _start(client)
    batch = client.get(f"/api/pantry/batches?ingredient_id={EGG}").json()[0]
    wasted = client.post(f"/api/pantry/batches/{batch['batch_id']}/discard", json={"reason": "WASTE", "note": "خراب شد"})
    assert wasted.status_code == 200
    assert _stock(client, EGG)["quantity"] == "0"
    ledger = client.get("/api/pantry/transactions?reason=WASTE").json()
    assert ledger[0]["delta_qty"] == "-6"
    assert ledger[0]["note"] == "خراب شد"
    stats = client.get("/api/pantry/waste").json()
    assert stats["events"] == 1
    assert stats["lines"][0]["ingredient_id"] == EGG
    assert stats["lines"][0]["quantity"] == "6"
    # Crossing the threshold still opens a shopping line.
    assert [line["ingredient_id"] for line in client.get("/api/shopping/lines").json()] == [EGG]
    _assert_ledger_matches_stock(client, start)


def test_manual_adjust_writes_the_difference_with_its_reason() -> None:
    client = signed_in_client()
    start = _start(client)
    adjusted = client.put(f"/api/pantry/stocks/{TOMATO}", json={"quantity": "1.5", "min_threshold": "2", "note": "شمارش"})
    assert adjusted.status_code == 200
    row = _stock(client, TOMATO)
    assert (row["quantity"], row["min_threshold"], row["status"]) == ("1.5", "2", "low")
    last = client.get("/api/pantry/transactions").json()[0]
    assert (last["delta_qty"], last["reason"], last["note"]) == ("-2.5", "MANUAL", "شمارش")
    assert client.put(f"/api/pantry/stocks/{TOMATO}", json={"quantity": "-1"}).status_code == 422
    _assert_ledger_matches_stock(client, start)


def test_moving_part_of_a_batch_keeps_the_total() -> None:
    client = signed_in_client()
    start = _start(client)
    freezer = next(loc for loc in client.get("/api/pantry/locations").json() if loc["kind"] == "freezer")
    batch = client.get(f"/api/pantry/batches?ingredient_id={BY_KEY['chicken'].ingredient_id}").json()[0]
    moved = client.patch(f"/api/pantry/batches/{batch['batch_id']}", json={"location_id": freezer["location_id"], "qty": "150"})
    assert moved.status_code == 200
    assert moved.json()["location_id"] == freezer["location_id"]
    assert moved.json()["quantity"] == "150"
    assert _stock(client, BY_KEY["chicken"].ingredient_id)["quantity"] == "400"
    too_much = client.patch(f"/api/pantry/batches/{batch['batch_id']}", json={"location_id": freezer["location_id"], "qty": "999"})
    assert too_much.status_code == 422
    # A non-empty location needs somewhere for its items to go.
    assert client.delete(f"/api/pantry/locations/{freezer['location_id']}").status_code == 409
    _assert_ledger_matches_stock(client, start)


def test_bulk_discard_is_all_or_nothing() -> None:
    client = signed_in_client()
    start = _start(client)
    ids = [batch["batch_id"] for batch in client.get("/api/pantry/batches").json()[:2]]
    bad = client.post("/api/pantry/batches/bulk", json={"action": "discard", "batch_ids": [*ids, 99999]})
    assert bad.status_code == 404
    assert client.get("/api/pantry/transactions").json() == []
    good = client.post("/api/pantry/batches/bulk", json={"action": "discard", "batch_ids": ids, "reason": "WASTE"})
    assert good.status_code == 200
    assert len(client.get("/api/pantry/transactions?reason=WASTE").json()) == 2
    _assert_ledger_matches_stock(client, start)


def test_barcode_links_to_an_ingredient() -> None:
    client = signed_in_client()
    assert client.get("/api/pantry/barcodes/6260000000001").json()["ingredient_id"] is None
    linked = client.put("/api/pantry/barcodes", json={"code": "6260000000001", "ingredient_id": EGG})
    assert linked.status_code == 200
    found = client.get("/api/pantry/barcodes/6260000000001").json()
    assert (found["ingredient_id"], found["name_fa"]) == (EGG, BY_KEY["egg"].name_fa)
    assert client.put("/api/pantry/barcodes", json={"code": "x", "ingredient_id": EGG}).status_code == 422


def test_stock_filters_and_usage_series() -> None:
    client = signed_in_client()
    client.put(f"/api/pantry/stocks/{TOMATO}", json={"quantity": "1", "min_threshold": "2"})
    low = client.get("/api/pantry/stocks?status=low").json()
    assert [row["ingredient_id"] for row in low] == [TOMATO]
    assert client.get("/api/pantry/stocks?q=تخم").json()[0]["ingredient_id"] == EGG
    usage = client.get("/api/pantry/usage?days=7").json()
    assert len(usage) == 7
    assert usage[-1]["day"] == date.today().isoformat()
    assert usage[-1]["used"] == "3"


def test_engine_invariant_holds_over_a_random_sequence() -> None:
    import random

    rng = random.Random(7)
    ledger = MemoryPantryLedger()
    user = 1
    start = {row.ingredient_id: row.quantity for row in ledger.list_stocks(user)}
    ids = list(start)

    for step in range(300):
        def apply(state: PantryState, step: int = step) -> None:
            ingredient_id = rng.choice(ids)
            action = rng.choice(["in", "take", "adjust", "waste", "move"])
            if action == "in":
                state.intake(
                    [Intake(ingredient_id, Decimal(rng.randint(1, 5)), expires_on=date.today() + timedelta(days=rng.randint(-2, 20)))],
                    "MANUAL",
                )
            elif action == "take":
                state.take([(ingredient_id, Decimal(rng.randint(1, 4)))], "PHOTO_COOK")
            elif action == "adjust":
                state.adjust(ingredient_id, Decimal(rng.randint(0, 10)), None)
            elif action == "waste" and state.batches:
                state.discard(rng.choice(list(state.batches)), "WASTE", None)
            elif action == "move" and state.batches:
                state.move(rng.choice(list(state.batches)), rng.choice(list(state.locations)))

        try:
            ledger.change(user, apply)
        except Exception:  # rejected changes must leave nothing behind
            pass

    totals = dict(start)
    for movement in ledger.list_transactions(user):
        totals[movement.ingredient_id] = totals.get(movement.ingredient_id, Decimal(0)) + movement.delta_qty
    snapshot = ledger.snapshot(user)
    for ingredient_id, quantity in snapshot.totals().items():
        assert quantity >= 0
        assert totals.get(ingredient_id, Decimal(0)) == quantity
    assert all(batch.quantity > 0 for batch in snapshot.batches.values())
