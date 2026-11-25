from collections.abc import Callable
from typing import TypeVar

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response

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
from app.modules.shopping.service import BasketOut, LineOut, ShoppingService, StoreOut, StorePriceOut
from app.shared.errors import BadRequestError, ConflictError, NotFoundError
from app.shared.module_routes import attach_boundary
from app.shared.pagination import PageParams
from app.shared.users import current_user, household_reader, household_writer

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
