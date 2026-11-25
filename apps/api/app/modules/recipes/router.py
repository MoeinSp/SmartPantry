from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.modules.recipes.service import RecipeOut, RecipeService, RecipeSummaryOut
from app.shared.errors import NotFoundError
from app.shared.module_routes import attach_boundary
from app.shared.users import current_user

router = APIRouter()
attach_boundary(router, "recipes")


def _service(request: Request) -> RecipeService:
    return request.app.state.recipes


@router.get("", response_model=list[RecipeSummaryOut])
def list_recipes(
    request: Request,
    max_cook_time_min: int | None = Query(default=None, ge=0),
    user_id: int = Depends(current_user),
) -> list[RecipeSummaryOut]:
    return _service(request).list_recipes(max_cook_time_min, user_id)


@router.get("/{recipe_id}", response_model=RecipeOut)
def get_recipe(
    recipe_id: int,
    request: Request,
    user_id: int = Depends(current_user),
) -> RecipeOut:
    try:
        return _service(request).get_recipe(recipe_id, user_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=exc.detail) from exc
