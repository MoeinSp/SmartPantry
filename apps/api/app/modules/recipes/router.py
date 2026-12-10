"""Recipe routes. Domain errors (not found / bad request / conflict) are mapped
to 404 / 422 / 409 by the app-wide error handlers.

Fixed paths (/suggestions, /cooks) are declared before /{recipe_id} so they
are not read as a recipe id.
"""

from fastapi import APIRouter, Depends, Query, Request, Response

from app.modules.recipes.schemas import (
    CookEventOut,
    CookPreviewOut,
    Difficulty,
    MetaIn,
    MetaOut,
    MissingOut,
    RecipeIn,
    RecipeOut,
    RecipeSummaryOut,
    ServingsIn,
    SharedRecipeOut,
    SuggestionOut,
)
from app.modules.recipes.service import RecipeService
from app.shared.module_routes import attach_boundary
from app.shared.pagination import PageParams
from app.shared.users import admin_user, current_user, household_reader, household_writer

router = APIRouter()
attach_boundary(router, "recipes")

_SERVINGS = Query(default=None, ge=1, le=50)


def _service(request: Request) -> RecipeService:
    return request.app.state.recipes


# ---- browsing --------------------------------------------------------------


@router.get("", response_model=list[RecipeSummaryOut])
def list_recipes(
    request: Request,
    response: Response,
    max_cook_time_min: int | None = Query(default=None, ge=0),
    q: str | None = Query(default=None, max_length=80),
    max_total_time_min: int | None = Query(default=None, ge=0),
    difficulty: Difficulty | None = Query(default=None),
    tags: list[str] | None = Query(default=None),
    only_available: bool = Query(default=False),
    favorites: bool = Query(default=False),
    mine: bool = Query(default=False),
    page: PageParams = Depends(),
    user_id: int = Depends(household_reader),
) -> list[RecipeSummaryOut]:
    rows = _service(request).list_recipes(
        max_cook_time_min,
        user_id,
        q=q,
        max_total_time_min=max_total_time_min,
        difficulty=difficulty,
        tags=tags,
        only_available=only_available,
        favorites=favorites,
        mine=mine,
    )
    return page.apply(
        rows,
        response,
        {
            "title": lambda r: r.title,
            "cook_time": lambda r: r.cook_time_min,
            "total_time": lambda r: r.prep_time_min + r.cook_time_min,
            "match": lambda r: float(r.match_percentage),
        },
    )


@router.get("/suggestions", response_model=list[SuggestionOut])
def suggestions(
    request: Request,
    limit: int = Query(default=10, ge=1, le=50),
    user_id: int = Depends(household_reader),
) -> list[SuggestionOut]:
    return _service(request).suggest(user_id, limit)


# ---- cook history ------------------------------------------------------------


@router.get("/cooks", response_model=list[CookEventOut])
def list_cooks(request: Request, user_id: int = Depends(household_reader)) -> list[CookEventOut]:
    return _service(request).list_cooks(user_id)


@router.post("/cooks/{event_id}/undo", response_model=CookEventOut)
def undo_cook(event_id: int, request: Request, user_id: int = Depends(household_writer)) -> CookEventOut:
    return _service(request).undo_cook(user_id, event_id)


# ---- personal recipes --------------------------------------------------------


@router.post("", response_model=RecipeOut, status_code=201)
def add_recipe(body: RecipeIn, request: Request, user_id: int = Depends(household_writer)) -> RecipeOut:
    return _service(request).add_recipe(user_id, body)


@router.get("/{recipe_id}", response_model=RecipeOut)
def get_recipe(
    recipe_id: int,
    request: Request,
    servings: int | None = _SERVINGS,
    user_id: int = Depends(household_reader),
) -> RecipeOut:
    return _service(request).get_recipe(recipe_id, user_id, servings)


@router.put("/{recipe_id}", response_model=RecipeOut)
def update_recipe(
    recipe_id: int, body: RecipeIn, request: Request, user_id: int = Depends(household_writer)
) -> RecipeOut:
    return _service(request).update_recipe(user_id, recipe_id, body)


@router.delete("/{recipe_id}", status_code=204)
def delete_recipe(recipe_id: int, request: Request, user_id: int = Depends(household_writer)) -> Response:
    _service(request).delete_recipe(user_id, recipe_id)
    return Response(status_code=204)


@router.patch("/{recipe_id}/meta", response_model=MetaOut)
def set_meta(recipe_id: int, body: MetaIn, request: Request, user_id: int = Depends(household_writer)) -> MetaOut:
    return _service(request).set_meta(user_id, recipe_id, body)


# ---- cooking -----------------------------------------------------------------


@router.get("/{recipe_id}/cook-preview", response_model=CookPreviewOut)
def preview_cook(
    recipe_id: int,
    request: Request,
    servings: int | None = _SERVINGS,
    user_id: int = Depends(household_reader),
) -> CookPreviewOut:
    return _service(request).preview_cook(user_id, recipe_id, servings)


@router.post("/{recipe_id}/cook", response_model=CookEventOut, status_code=201)
def cook(
    recipe_id: int, request: Request, body: ServingsIn | None = None, user_id: int = Depends(household_writer)
) -> CookEventOut:
    return _service(request).cook(user_id, recipe_id, body.servings if body else None)


# ---- shopping ----------------------------------------------------------------


@router.get("/{recipe_id}/missing", response_model=list[MissingOut])
def missing(
    recipe_id: int,
    request: Request,
    servings: int | None = _SERVINGS,
    include_optional: bool = Query(default=False),
    user_id: int = Depends(household_reader),
) -> list[MissingOut]:
    return _service(request).missing(user_id, recipe_id, servings, include_optional)


@router.post("/{recipe_id}/missing/shopping", response_model=list[MissingOut])
def add_missing_to_shopping(
    recipe_id: int,
    request: Request,
    body: ServingsIn | None = None,
    include_optional: bool = Query(default=False),
    user_id: int = Depends(household_writer),
) -> list[MissingOut]:
    return _service(request).add_missing_to_shopping(
        user_id, recipe_id, body.servings if body else None, include_optional
    )


# ---- the shared recipe book, for the admin panel (/api/admin/recipes) ----------

admin_router = APIRouter()


@admin_router.get("", response_model=list[SharedRecipeOut])
def list_shared(request: Request, _: int = Depends(admin_user)) -> list[SharedRecipeOut]:
    return _service(request).list_shared()


@admin_router.post("", response_model=RecipeOut, status_code=201)
def add_shared(body: RecipeIn, request: Request, admin_id: int = Depends(admin_user)) -> RecipeOut:
    return _service(request).add_shared(admin_id, body)


@admin_router.get("/{recipe_id}", response_model=RecipeOut)
def get_shared(recipe_id: int, request: Request, admin_id: int = Depends(admin_user)) -> RecipeOut:
    return _service(request).get_recipe(recipe_id, admin_id)


@admin_router.put("/{recipe_id}", response_model=RecipeOut)
def update_shared(recipe_id: int, body: RecipeIn, request: Request, admin_id: int = Depends(admin_user)) -> RecipeOut:
    return _service(request).update_shared(admin_id, recipe_id, body)


@admin_router.delete("/{recipe_id}", status_code=204)
def delete_shared(recipe_id: int, request: Request, _: int = Depends(admin_user)) -> Response:
    _service(request).delete_shared(recipe_id)
    return Response(status_code=204)
