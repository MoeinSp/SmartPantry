from fastapi import APIRouter, Depends, HTTPException, Request, Response

from app.modules.shopping.service import BasketOut, LineOut, ShoppingService, StoreOut, StorePriceOut
from app.shared.errors import NotFoundError
from app.shared.module_routes import attach_boundary
from app.shared.pagination import PageParams
from app.shared.users import current_user

router = APIRouter()
attach_boundary(router, "shopping")


def _service(request: Request) -> ShoppingService:
    return request.app.state.shopping


@router.get("/stores", response_model=list[StoreOut])
def list_stores(request: Request) -> list[StoreOut]:
    return _service(request).list_stores()


@router.get("/stores/{store_id}/prices", response_model=list[StorePriceOut])
def list_prices(store_id: int, request: Request) -> list[StorePriceOut]:
    try:
        return _service(request).list_prices(store_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=exc.detail) from exc


@router.get("/lines", response_model=list[LineOut])
def list_lines(
    request: Request,
    response: Response,
    page: PageParams = Depends(),
    user_id: int = Depends(current_user),
) -> list[LineOut]:
    rows = _service(request).list_lines(user_id)
    return page.apply(rows, response, {"name": lambda r: r.name_fa})


@router.get("/baskets", response_model=list[BasketOut])
def lowest_baskets(request: Request, user_id: int = Depends(current_user)) -> list[BasketOut]:
    return _service(request).lowest_baskets(user_id)


@router.post("/lines/{ingredient_id}/bought", response_model=list[LineOut])
def mark_bought(
    ingredient_id: int,
    request: Request,
    user_id: int = Depends(current_user),
) -> list[LineOut]:
    try:
        return _service(request).mark_bought(user_id, ingredient_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=exc.detail) from exc
