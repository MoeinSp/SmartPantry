from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response

from app.modules.catalog.schemas import IngredientOut
from app.modules.catalog.service import CatalogService
from app.shared.module_routes import attach_boundary
from app.shared.errors import BadRequestError, NotFoundError
from app.shared.pagination import PageParams

router = APIRouter()
attach_boundary(router, "catalog")


def _service(request: Request) -> CatalogService:
    return request.app.state.catalog


@router.get("/ingredients", response_model=list[IngredientOut])
def list_ingredients(
    request: Request,
    response: Response,
    category: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=60),
    page: PageParams = Depends(),
) -> list[IngredientOut]:
    try:
        rows = _service(request).list_ingredients(category)
        if q:
            needle = q.strip().casefold()
            rows = [r for r in rows if needle in r.name_fa.casefold() or needle in (r.name_en or "").casefold()]
        return page.apply(rows, response, {"name": lambda r: r.name_fa, "category": lambda r: r.category, "id": lambda r: r.ingredient_id})
    except BadRequestError as exc:
        raise HTTPException(status_code=422, detail=exc.detail) from exc


@router.get("/ingredients/{ingredient_id}", response_model=IngredientOut)
def get_ingredient(ingredient_id: int, request: Request) -> IngredientOut:
    try:
        return _service(request).get_ingredient(ingredient_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=exc.detail) from exc
