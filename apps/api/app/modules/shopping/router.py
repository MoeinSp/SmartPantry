from collections.abc import Callable
from typing import TypeVar

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from app.modules.shopping.schemas import (
    BudgetIn,
    BudgetOut,
    FillOut,
    ItemIn,
    ItemOut,
    ItemPatch,
    ListDetailOut,
    ListIn,
    ListOut,
    ListPatch,
    PlanIn,
    PriceHistoryOut,
    PurchaseIn,
    PurchaseOut,
    ShareOut,
    SharedListOut,
    SpendingMonth,
)
from app.modules.shopping.service import BasketOut, LineOut, NearbyShopOut, ShoppingService, StoreOut, StorePriceOut
from app.modules.shopping.price_sync import STALE_DAYS, PriceSync
from app.shared.errors import BadRequestError, ConflictError, NotFoundError
from app.shared.module_routes import attach_boundary
from app.shared.pagination import PageParams
from app.shared.users import admin_user, current_user, household_reader, household_writer

router = APIRouter()
attach_boundary(router, "shopping")

T = TypeVar("T")


def _service(request: Request) -> ShoppingService:
    return request.app.state.shopping


def _run(call: Callable[[], T]) -> T:
    try:
        return call()
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=exc.detail) from exc
    except BadRequestError as exc:
        raise HTTPException(status_code=400, detail=exc.detail) from exc
    except ConflictError as exc:
        raise HTTPException(status_code=409, detail=exc.detail) from exc


# ---- stores and the flat list ------------------------------------------------


@router.get("/stores", response_model=list[StoreOut])
def list_stores(request: Request) -> list[StoreOut]:
    return _service(request).list_stores()


@router.get("/stores/{store_id}/prices", response_model=list[StorePriceOut])
def list_prices(store_id: int, request: Request) -> list[StorePriceOut]:
    return _run(lambda: _service(request).list_prices(store_id))


@router.get("/lines", response_model=list[LineOut])
def list_lines(
    request: Request,
    response: Response,
    page: PageParams = Depends(),
    user_id: int = Depends(household_reader),
) -> list[LineOut]:
    rows = _service(request).list_lines(user_id)
    return page.apply(rows, response, {"name": lambda r: r.name_fa})


@router.get("/baskets", response_model=list[BasketOut])
def lowest_baskets(
    request: Request,
    list_id: int | None = Query(default=None),
    user_id: int = Depends(household_reader),
) -> list[BasketOut]:
    return _run(lambda: _service(request).lowest_baskets(user_id, list_id=list_id))


@router.get("/nearby", response_model=list[NearbyShopOut])
def nearby(
    request: Request,
    lat: float = Query(ge=-90, le=90),
    lon: float = Query(ge=-180, le=180),
    mode: str = Query(default="car", pattern="^(car|foot)$"),
    user_id: int = Depends(household_reader),
) -> list[NearbyShopOut]:
    """Supermarkets within about 3 km, nearest first by road, with this list's cost at known stores."""
    return _run(lambda: _service(request).nearby(user_id, lat, lon, mode))


@router.post("/lines/{ingredient_id}/bought", response_model=list[LineOut])
def mark_bought(ingredient_id: int, request: Request, user_id: int = Depends(household_writer)) -> list[LineOut]:
    return _run(lambda: _service(request).mark_bought(user_id, ingredient_id))


# ---- lists ---------------------------------------------------------------------


@router.get("/lists", response_model=list[ListOut])
def lists(request: Request, user_id: int = Depends(household_reader)) -> list[ListOut]:
    return _service(request).lists(user_id)


@router.post("/lists", response_model=ListOut, status_code=201)
def create_list(body: ListIn, request: Request, user_id: int = Depends(household_writer)) -> ListOut:
    return _run(lambda: _service(request).create_list(user_id, body))


@router.get("/lists/{list_id}", response_model=ListDetailOut)
def list_detail(list_id: int, request: Request, user_id: int = Depends(household_reader)) -> ListDetailOut:
    return _run(lambda: _service(request).list_detail(user_id, list_id))


@router.patch("/lists/{list_id}", response_model=ListOut)
def update_list(list_id: int, body: ListPatch, request: Request, user_id: int = Depends(household_writer)) -> ListOut:
    return _run(lambda: _service(request).update_list(user_id, list_id, body))


@router.delete("/lists/{list_id}", status_code=204)
def delete_list(list_id: int, request: Request, user_id: int = Depends(household_writer)) -> Response:
    _run(lambda: _service(request).delete_list(user_id, list_id))
    return Response(status_code=204)


@router.post("/lists/{list_id}/items", response_model=ItemOut, status_code=201)
def add_item(list_id: int, body: ItemIn, request: Request, user_id: int = Depends(household_writer)) -> ItemOut:
    return _run(lambda: _service(request).add_item(user_id, list_id, body))


@router.patch("/items/{item_id}", response_model=ItemOut)
def update_item(item_id: int, body: ItemPatch, request: Request, user_id: int = Depends(household_writer)) -> ItemOut:
    return _run(lambda: _service(request).update_item(user_id, item_id, body))


@router.delete("/items/{item_id}", response_model=ItemOut)
def remove_item(item_id: int, request: Request, user_id: int = Depends(household_writer)) -> ItemOut:
    """Returns the removed line so the client can offer Undo by adding it back."""
    return _run(lambda: _service(request).remove_item(user_id, item_id))


@router.post("/lists/{list_id}/plans", response_model=ListOut)
def plan_recipe(list_id: int, body: PlanIn, request: Request, user_id: int = Depends(household_writer)) -> ListOut:
    return _run(lambda: _service(request).plan_recipe(user_id, list_id, body))


@router.delete("/lists/{list_id}/plans/{recipe_id}", response_model=ListOut)
def unplan_recipe(list_id: int, recipe_id: int, request: Request, user_id: int = Depends(household_writer)) -> ListOut:
    return _run(lambda: _service(request).unplan_recipe(user_id, list_id, recipe_id))


@router.post("/lists/{list_id}/fill", response_model=FillOut)
def fill(list_id: int, request: Request, user_id: int = Depends(household_writer)) -> FillOut:
    return _run(lambda: _service(request).fill(user_id, list_id))


@router.post("/lists/{list_id}/share", response_model=ShareOut)
def share(list_id: int, request: Request, user_id: int = Depends(household_writer)) -> ShareOut:
    return _run(lambda: _service(request).share(user_id, list_id))


@router.delete("/lists/{list_id}/share", response_model=ListOut)
def unshare(list_id: int, request: Request, user_id: int = Depends(household_writer)) -> ListOut:
    return _run(lambda: _service(request).unshare(user_id, list_id))


@router.get("/shared/{token}", response_model=SharedListOut)
def shared(token: str, request: Request) -> SharedListOut:
    """Read-only view of a shared list. Anyone with the link can read it."""
    return _run(lambda: _service(request).shared(token))


# ---- purchases, prices and budget ---------------------------------------------


@router.post("/purchases", response_model=PurchaseOut, status_code=201)
def record_purchase(body: PurchaseIn, request: Request, user_id: int = Depends(household_writer)) -> PurchaseOut:
    return _run(lambda: _service(request).record_purchase(user_id, body))


@router.get("/purchases", response_model=list[PurchaseOut])
def purchases(
    request: Request,
    month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    user_id: int = Depends(household_reader),
) -> list[PurchaseOut]:
    return _run(lambda: _service(request).purchases(user_id, month))


@router.get("/prices/{ingredient_id}/history", response_model=PriceHistoryOut)
def price_history(ingredient_id: int, request: Request, user_id: int = Depends(household_reader)) -> PriceHistoryOut:
    return _run(lambda: _service(request).price_history(user_id, ingredient_id))


@router.get("/budget", response_model=BudgetOut)
def budget(
    request: Request,
    month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    user_id: int = Depends(household_reader),
) -> BudgetOut:
    return _run(lambda: _service(request).budget(user_id, month))


@router.put("/budget", response_model=BudgetOut)
def set_budget(body: BudgetIn, request: Request, user_id: int = Depends(household_writer)) -> BudgetOut:
    return _run(lambda: _service(request).set_budget(user_id, body))


@router.get("/spending", response_model=list[SpendingMonth])
def spending(
    request: Request,
    months: int = Query(default=6, ge=1, le=24),
    user_id: int = Depends(household_reader),
) -> list[SpendingMonth]:
    return _run(lambda: _service(request).spending(user_id, months))


# ---- keeping prices current, for the admin panel (/api/admin/price-sync) ---------

admin_router = APIRouter()


class PriceFeedIn(BaseModel):
    url: str = Field(min_length=8, max_length=500, pattern=r"^https?://")
    enabled: bool = True


class PriceFeedOut(BaseModel):
    store_id: int
    store_name: str
    url: str
    enabled: bool
    last_run_at: datetime | None
    last_status: str | None
    last_count: int


class PriceRunOut(BaseModel):
    ran_at: datetime
    trigger: str
    from_purchases: int
    from_feeds: int
    note: str | None


class PriceSyncOut(BaseModel):
    prices: int
    stale: int
    stale_days: int
    from_admin: int
    from_purchases: int
    from_feeds: int
    feeds: list[PriceFeedOut]
    runs: list[PriceRunOut]


class PriceRunResultOut(BaseModel):
    ran: bool
    from_purchases: int
    from_feeds: int
    notes: list[str]


def _sync(request: Request) -> PriceSync:
    return request.app.state.price_sync


def _sync_status(request: Request) -> PriceSyncOut:
    sync = _sync(request)
    store = sync._store
    total, stale, sources = store.freshness()
    names = {row.store_id: row.name for row in _service(request).list_stores()}
    return PriceSyncOut(
        prices=total,
        stale=stale,
        stale_days=STALE_DAYS,
        from_admin=sources["admin"],
        from_purchases=sources["purchases"],
        from_feeds=sources["feed"],
        feeds=[PriceFeedOut(store_name=names.get(feed.store_id, str(feed.store_id)), **feed.__dict__) for feed in store.feeds()],
        runs=[PriceRunOut(**run.__dict__) for run in store.runs(10)],
    )


@admin_router.get("", response_model=PriceSyncOut)
def price_sync_status(request: Request, _: int = Depends(admin_user)) -> PriceSyncOut:
    return _sync_status(request)


@admin_router.post("/run", response_model=PriceRunResultOut)
def run_price_sync(request: Request, _: int = Depends(admin_user)) -> PriceRunResultOut:
    result = _sync(request).run("admin")
    return PriceRunResultOut(ran=result.ran, from_purchases=result.from_purchases, from_feeds=result.from_feeds, notes=list(result.notes))


@admin_router.put("/feeds/{store_id}", response_model=PriceSyncOut)
def set_price_feed(store_id: int, body: PriceFeedIn, request: Request, _: int = Depends(admin_user)) -> PriceSyncOut:
    if store_id not in {row.store_id for row in _service(request).list_stores()}:
        raise HTTPException(status_code=404, detail="فروشگاه پیدا نشد")
    _sync(request)._store.set_feed(store_id, body.url.strip(), body.enabled)
    return _sync_status(request)


@admin_router.delete("/feeds/{store_id}", response_model=PriceSyncOut)
def delete_price_feed(store_id: int, request: Request, _: int = Depends(admin_user)) -> PriceSyncOut:
    _sync(request)._store.delete_feed(store_id)
    return _sync_status(request)
