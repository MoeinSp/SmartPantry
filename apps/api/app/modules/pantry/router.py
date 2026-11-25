from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

from app.shared.users import current_user
from app.modules.pantry.service import ItemIn, MovementOut, PantryService, StockOut
from app.shared.errors import BadRequestError, ConflictError, NotFoundError
from app.shared.module_routes import attach_boundary
from app.shared.pagination import PageParams
from fastapi import Depends

router = APIRouter()
attach_boundary(router, "pantry")


class RestockIn(BaseModel):
    photo_id: int | None = None
    reason: Literal["RESTOCK_PHOTO", "RECEIPT", "MANUAL"]
    items: list[ItemIn]


class CookIn(BaseModel):
    photo_id: int | None = None
    recipe_id: int | None = None
    items: list[ItemIn]


def _service(request: Request) -> PantryService:
    return request.app.state.pantry


def _http(exc: Exception) -> None:
    if isinstance(exc, NotFoundError):
        raise HTTPException(status_code=404, detail=exc.detail) from exc
    if isinstance(exc, BadRequestError):
        raise HTTPException(status_code=422, detail=exc.detail) from exc
    if isinstance(exc, ConflictError):
        raise HTTPException(status_code=409, detail=exc.detail) from exc
    raise exc


@router.get("/stocks", response_model=list[StockOut])
def list_stocks(
    request: Request,
    response: Response,
    page: PageParams = Depends(),
    user_id: int = Depends(current_user),
) -> list[StockOut]:
    try:
        rows = _service(request).list_stocks(user_id)
        return page.apply(rows, response, {"name": lambda r: r.name_fa, "quantity": lambda r: float(r.quantity)})
    except (NotFoundError, BadRequestError, ConflictError) as exc:
        _http(exc)
        raise


@router.get("/transactions", response_model=list[MovementOut])
def list_transactions(
    request: Request,
    response: Response,
    page: PageParams = Depends(),
    user_id: int = Depends(current_user),
) -> list[MovementOut]:
    try:
        rows = _service(request).list_transactions(user_id)
        return page.apply(rows, response, {"id": lambda r: r.tx_id, "name": lambda r: r.name_fa})
    except (NotFoundError, BadRequestError, ConflictError) as exc:
        _http(exc)
        raise


@router.post("/restocks", response_model=list[StockOut])
def restock(body: RestockIn, request: Request, user_id: int = Depends(current_user)) -> list[StockOut]:
    try:
        return _service(request).restock(user_id, body.photo_id, body.reason, body.items)
    except (NotFoundError, BadRequestError, ConflictError) as exc:
        _http(exc)
        raise


@router.post("/cooks", response_model=list[StockOut])
def cook(body: CookIn, request: Request, user_id: int = Depends(current_user)) -> list[StockOut]:
    try:
        return _service(request).cook(user_id, body.recipe_id, body.photo_id, body.items)
    except (NotFoundError, BadRequestError, ConflictError) as exc:
        _http(exc)
        raise
