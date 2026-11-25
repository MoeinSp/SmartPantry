from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from app.modules.pantry.service import (
    AdjustIn,
    BarcodeIn,
    BarcodeOut,
    BatchOut,
    BatchPatch,
    BulkIn,
    DiscardIn,
    ItemIn,
    LocationIn,
    LocationOut,
    LocationPatch,
    MovementOut,
    PantryService,
    StockOut,
    UsagePoint,
    WasteOut,
)
from app.shared.errors import BadRequestError, ConflictError, NotFoundError
from app.shared.module_routes import attach_boundary
from app.shared.pagination import PageParams
from app.shared.users import current_user, household_reader, household_writer

router = APIRouter()
attach_boundary(router, "pantry")

_ERRORS = (NotFoundError, BadRequestError, ConflictError)


class RestockIn(BaseModel):
    photo_id: int | None = None
    reason: Literal["RESTOCK_PHOTO", "RECEIPT", "MANUAL"]
    items: list[ItemIn]
    note: str | None = Field(default=None, max_length=200)


class CookIn(BaseModel):
    photo_id: int | None = None
    recipe_id: int | None = None
    items: list[ItemIn]


def _service(request: Request) -> PantryService:
    return request.app.state.pantry


def _http(exc: Exception) -> HTTPException:
    if isinstance(exc, NotFoundError):
        return HTTPException(status_code=404, detail=exc.detail)
    if isinstance(exc, BadRequestError):
        return HTTPException(status_code=422, detail=exc.detail)
    if isinstance(exc, ConflictError):
        return HTTPException(status_code=409, detail=exc.detail)
    raise exc


def _run(action):
    try:
        return action()
    except _ERRORS as exc:
        raise _http(exc) from exc


# ---- stock ---------------------------------------------------------------


@router.get("/stocks", response_model=list[StockOut])
def list_stocks(
    request: Request,
    response: Response,
    page: PageParams = Depends(),
    status: Literal["ok", "low", "expiring", "expired"] | None = Query(default=None),
    location_id: int | None = Query(default=None),
    category: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=60),
    user_id: int = Depends(household_reader),
) -> list[StockOut]:
    def act():
        rows = _service(request).list_stocks(user_id)
        if status is not None:
            rows = [row for row in rows if row.status == status]
        if location_id is not None:
            rows = [row for row in rows if location_id in row.location_ids]
        if category is not None:
            rows = [row for row in rows if row.category == category]
        if q:
            needle = q.strip().casefold()
            rows = [row for row in rows if needle in row.name_fa.casefold()]
        return page.apply(
            rows,
            response,
            {
                "name": lambda r: r.name_fa,
                "quantity": lambda r: float(r.quantity),
                "expiry": lambda r: (r.expires_on is None, r.expires_on or date.max),
            },
        )

    return _run(act)


@router.put("/stocks/{ingredient_id}", response_model=list[StockOut])
def adjust_stock(
    ingredient_id: int, body: AdjustIn, request: Request, user_id: int = Depends(household_writer)
) -> list[StockOut]:
    return _run(lambda: _service(request).adjust(user_id, ingredient_id, body))


@router.post("/restocks", response_model=list[StockOut])
def restock(body: RestockIn, request: Request, user_id: int = Depends(household_writer)) -> list[StockOut]:
    return _run(lambda: _service(request).restock(user_id, body.photo_id, body.reason, body.items, body.note))


@router.post("/cooks", response_model=list[StockOut])
def cook(body: CookIn, request: Request, user_id: int = Depends(household_writer)) -> list[StockOut]:
    return _run(lambda: _service(request).cook(user_id, body.recipe_id, body.photo_id, body.items))


# ---- batches -------------------------------------------------------------


@router.get("/batches", response_model=list[BatchOut])
def list_batches(
    request: Request,
    ingredient_id: int | None = Query(default=None),
    user_id: int = Depends(household_reader),
) -> list[BatchOut]:
    return _run(lambda: _service(request).list_batches(user_id, ingredient_id))


@router.patch("/batches/{batch_id}", response_model=BatchOut)
def update_batch(
    batch_id: int, body: BatchPatch, request: Request, user_id: int = Depends(household_writer)
) -> BatchOut:
    return _run(lambda: _service(request).update_batch(user_id, batch_id, body))


@router.post("/batches/{batch_id}/discard", response_model=list[StockOut])
def discard_batch(
    batch_id: int, body: DiscardIn, request: Request, user_id: int = Depends(household_writer)
) -> list[StockOut]:
    return _run(lambda: _service(request).discard(user_id, batch_id, body))


@router.post("/batches/bulk", response_model=list[StockOut])
def bulk_batches(body: BulkIn, request: Request, user_id: int = Depends(household_writer)) -> list[StockOut]:
    return _run(lambda: _service(request).bulk(user_id, body))


# ---- locations -----------------------------------------------------------


@router.get("/locations", response_model=list[LocationOut])
def list_locations(request: Request, user_id: int = Depends(household_reader)) -> list[LocationOut]:
    return _run(lambda: _service(request).list_locations(user_id))


@router.post("/locations", response_model=LocationOut, status_code=201)
def add_location(body: LocationIn, request: Request, user_id: int = Depends(household_writer)) -> LocationOut:
    return _run(lambda: _service(request).add_location(user_id, body))


@router.patch("/locations/{location_id}", response_model=LocationOut)
def update_location(
    location_id: int, body: LocationPatch, request: Request, user_id: int = Depends(household_writer)
) -> LocationOut:
    return _run(lambda: _service(request).update_location(user_id, location_id, body))


@router.delete("/locations/{location_id}", status_code=204)
def remove_location(
    location_id: int,
    request: Request,
    move_to: int | None = Query(default=None),
    user_id: int = Depends(household_writer),
) -> Response:
    _run(lambda: _service(request).remove_location(user_id, location_id, move_to))
    return Response(status_code=204)


# ---- history, waste and barcodes --------------------------------------------


@router.get("/transactions", response_model=list[MovementOut])
def list_transactions(
    request: Request,
    response: Response,
    page: PageParams = Depends(),
    reason: Literal["PHOTO_COOK", "RESTOCK_PHOTO", "RECEIPT", "MANUAL", "WASTE"] | None = Query(default=None),
    ingredient_id: int | None = Query(default=None),
    since: date | None = Query(default=None),
    user_id: int = Depends(household_reader),
) -> list[MovementOut]:
    def act():
        rows = _service(request).list_transactions(user_id, reason, ingredient_id, since)
        return page.apply(rows, response, {"id": lambda r: r.tx_id, "name": lambda r: r.name_fa})

    return _run(act)


@router.get("/usage", response_model=list[UsagePoint])
def usage(
    request: Request,
    days: int = Query(default=14, ge=1, le=90),
    user_id: int = Depends(household_reader),
) -> list[UsagePoint]:
    return _run(lambda: _service(request).usage(user_id, days))


@router.get("/waste", response_model=WasteOut)
def waste(
    request: Request,
    days: int = Query(default=30, ge=1, le=365),
    user_id: int = Depends(household_reader),
) -> WasteOut:
    return _run(lambda: _service(request).waste(user_id, days))


@router.get("/barcodes/{code}", response_model=BarcodeOut)
def lookup_barcode(code: str, request: Request, user_id: int = Depends(household_reader)) -> BarcodeOut:
    return _run(lambda: _service(request).lookup_barcode(user_id, code))


@router.put("/barcodes", response_model=BarcodeOut)
def link_barcode(body: BarcodeIn, request: Request, user_id: int = Depends(household_writer)) -> BarcodeOut:
    return _run(lambda: _service(request).link_barcode(user_id, body))
