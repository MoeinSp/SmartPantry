from fastapi import APIRouter, Depends, Query, Request, Response

from app.modules.catalog.schemas import ConversionIn, ConversionOut, ConvertOut, IngredientIn, IngredientOut
from app.modules.catalog.service import CatalogService
from app.shared.module_routes import attach_boundary
from app.shared.pagination import PageParams
from app.shared.users import current_user, optional_user

# Domain errors (not found / bad request / conflict) map to 404 / 422 / 409 in
# the shared error handlers.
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
    mine: bool = Query(default=False),
    page: PageParams = Depends(),
    user_id: int | None = Depends(optional_user),
) -> list[IngredientOut]:
    rows = _service(request).list_ingredients(category, user_id)
    if mine:
        rows = [r for r in rows if r.is_custom]
    if q:
        needle = q.strip().casefold()
        rows = [r for r in rows if needle in r.name_fa.casefold() or needle in (r.name_en or "").casefold()]
    return page.apply(rows, response, {"name": lambda r: r.name_fa, "category": lambda r: r.category, "id": lambda r: r.ingredient_id})


@router.post("/ingredients", response_model=IngredientOut, status_code=201)
def add_ingredient(body: IngredientIn, request: Request, user_id: int = Depends(current_user)) -> IngredientOut:
    return _service(request).add_custom(user_id, body)


@router.get("/ingredients/{ingredient_id}", response_model=IngredientOut)
def get_ingredient(
    ingredient_id: int, request: Request, user_id: int | None = Depends(optional_user)
) -> IngredientOut:
    return _service(request).get_ingredient(ingredient_id, user_id)


@router.put("/ingredients/{ingredient_id}", response_model=IngredientOut)
def update_ingredient(
    ingredient_id: int, body: IngredientIn, request: Request, user_id: int = Depends(current_user)
) -> IngredientOut:
    return _service(request).update_custom(user_id, ingredient_id, body)


@router.delete("/ingredients/{ingredient_id}", status_code=204)
def delete_ingredient(ingredient_id: int, request: Request, user_id: int = Depends(current_user)) -> Response:
    _service(request).delete_custom(user_id, ingredient_id)
    return Response(status_code=204)


@router.get("/ingredients/{ingredient_id}/conversions", response_model=list[ConversionOut])
def list_conversions(
    ingredient_id: int, request: Request, user_id: int | None = Depends(optional_user)
) -> list[ConversionOut]:
    return _service(request).list_conversions(ingredient_id, user_id)


@router.put("/ingredients/{ingredient_id}/conversions/{unit}", response_model=list[ConversionOut])
def set_conversion(
    ingredient_id: int, unit: str, body: ConversionIn, request: Request, user_id: int = Depends(current_user)
) -> list[ConversionOut]:
    return _service(request).set_conversion(user_id, ingredient_id, unit, body.factor)


@router.delete("/ingredients/{ingredient_id}/conversions/{unit}", status_code=204)
def remove_conversion(
    ingredient_id: int, unit: str, request: Request, user_id: int = Depends(current_user)
) -> Response:
    _service(request).remove_conversion(user_id, ingredient_id, unit)
    return Response(status_code=204)


@router.get("/ingredients/{ingredient_id}/convert", response_model=ConvertOut)
def convert(
    ingredient_id: int,
    request: Request,
    qty: str = Query(max_length=20),
    unit: str = Query(max_length=8),
    user_id: int | None = Depends(optional_user),
) -> ConvertOut:
    return _service(request).convert(ingredient_id, qty, unit, user_id)
