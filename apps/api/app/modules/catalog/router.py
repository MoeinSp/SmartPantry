from fastapi import APIRouter, HTTPException, Query, Request

from app.modules.catalog.schemas import IngredientOut
from app.modules.catalog.service import CatalogService
from app.shared.module_routes import attach_boundary
from app.shared.errors import BadRequestError, NotFoundError

router = APIRouter()
attach_boundary(router, "catalog")


def _service(request: Request) -> CatalogService:
    return request.app.state.catalog


@router.get("/ingredients", response_model=list[IngredientOut])
def list_ingredients(
    request: Request,
    category: str | None = Query(default=None),
) -> list[IngredientOut]:
    try:
        return _service(request).list_ingredients(category)
    except BadRequestError as exc:
        raise HTTPException(status_code=422, detail=exc.detail) from exc


@router.get("/ingredients/{ingredient_id}", response_model=IngredientOut)
def get_ingredient(ingredient_id: int, request: Request) -> IngredientOut:
    try:
        return _service(request).get_ingredient(ingredient_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=exc.detail) from exc
