"""Admin routes. Each one needs a signed-in account with is_admin."""

from fastapi import APIRouter, Depends, Query, Request, Response

from app.modules.admin.schemas import (
    AdminAssistantIn,
    AdminAssistantOut,
    AdminAssistantTestOut,
    AdminIngredientIn,
    AdminIngredientOut,
    AdminOverviewOut,
    AdminPriceIn,
    AdminPriceRowOut,
    AdminPricesIn,
    AdminPricesOut,
    AdminStoreIn,
    AdminStoreOut,
    AdminSystemOut,
    AdminUserOut,
    AdminUserPatchIn,
    AdminUsersOut,
)
from app.modules.admin.service import AdminService
from app.shared.module_routes import attach_boundary
from app.shared.users import current_user

router = APIRouter()
attach_boundary(router, "admin")


def _service(request: Request) -> AdminService:
    return request.app.state.admin


def admin_user(request: Request, user_id: int = Depends(current_user)) -> int:
    return _service(request).require_admin(user_id)


@router.get("/overview", response_model=AdminOverviewOut)
def overview(request: Request, _: int = Depends(admin_user)) -> AdminOverviewOut:
    return _service(request).overview()


# ---- stores and prices --------------------------------------------------------


@router.get("/stores", response_model=list[AdminStoreOut])
def stores(request: Request, _: int = Depends(admin_user)) -> list[AdminStoreOut]:
    return _service(request).stores()


@router.post("/stores", response_model=AdminStoreOut, status_code=201)
def add_store(body: AdminStoreIn, request: Request, _: int = Depends(admin_user)) -> AdminStoreOut:
    return _service(request).add_store(body)


@router.patch("/stores/{store_id}", response_model=AdminStoreOut)
def update_store(store_id: int, body: AdminStoreIn, request: Request, _: int = Depends(admin_user)) -> AdminStoreOut:
    return _service(request).update_store(store_id, body)


@router.delete("/stores/{store_id}", status_code=204)
def delete_store(store_id: int, request: Request, _: int = Depends(admin_user)) -> Response:
    _service(request).delete_store(store_id)
    return Response(status_code=204)


@router.get("/stores/{store_id}/prices", response_model=list[AdminPriceRowOut])
def prices(store_id: int, request: Request, _: int = Depends(admin_user)) -> list[AdminPriceRowOut]:
    return _service(request).prices(store_id)


@router.put("/stores/{store_id}/prices", response_model=AdminPricesOut)
def set_prices(store_id: int, body: AdminPricesIn, request: Request, _: int = Depends(admin_user)) -> AdminPricesOut:
    return _service(request).set_prices(store_id, body)


@router.put("/stores/{store_id}/prices/{ingredient_id}", response_model=AdminPriceRowOut)
def set_price(
    store_id: int, ingredient_id: int, body: AdminPriceIn, request: Request, _: int = Depends(admin_user)
) -> AdminPriceRowOut:
    return _service(request).set_price(store_id, ingredient_id, body.unit_price)


@router.delete("/stores/{store_id}/prices/{ingredient_id}", status_code=204)
def delete_price(store_id: int, ingredient_id: int, request: Request, _: int = Depends(admin_user)) -> Response:
    _service(request).delete_price(store_id, ingredient_id)
    return Response(status_code=204)


# ---- the shared catalog -------------------------------------------------------


@router.get("/ingredients", response_model=list[AdminIngredientOut])
def ingredients(request: Request, _: int = Depends(admin_user)) -> list[AdminIngredientOut]:
    return _service(request).ingredients()


@router.post("/ingredients", response_model=AdminIngredientOut, status_code=201)
def add_ingredient(body: AdminIngredientIn, request: Request, _: int = Depends(admin_user)) -> AdminIngredientOut:
    return _service(request).add_ingredient(body)


@router.put("/ingredients/{ingredient_id}", response_model=AdminIngredientOut)
def update_ingredient(
    ingredient_id: int, body: AdminIngredientIn, request: Request, _: int = Depends(admin_user)
) -> AdminIngredientOut:
    return _service(request).update_ingredient(ingredient_id, body)


# ---- accounts -----------------------------------------------------------------


@router.get("/users", response_model=AdminUsersOut)
def users(
    request: Request,
    q: str = Query(default="", max_length=120),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    admins: bool = Query(default=False),
    _: int = Depends(admin_user),
) -> AdminUsersOut:
    return _service(request).users(q, limit, offset, admins)


@router.patch("/users/{user_id}", response_model=AdminUserOut)
def update_user(user_id: int, body: AdminUserPatchIn, request: Request, acting: int = Depends(admin_user)) -> AdminUserOut:
    return _service(request).set_admin(acting, user_id, body.is_admin)


@router.delete("/users/{user_id}", status_code=204)
def delete_user(user_id: int, request: Request, acting: int = Depends(admin_user)) -> Response:
    _service(request).delete_user(acting, user_id)
    return Response(status_code=204)


# ---- settings and system ---------------------------------------------------------


@router.get("/settings/assistant", response_model=AdminAssistantOut)
def assistant(request: Request, _: int = Depends(admin_user)) -> AdminAssistantOut:
    return _service(request).assistant()


@router.put("/settings/assistant", response_model=AdminAssistantOut)
def set_assistant(body: AdminAssistantIn, request: Request, _: int = Depends(admin_user)) -> AdminAssistantOut:
    return _service(request).set_assistant(body)


@router.post("/settings/assistant/test", response_model=AdminAssistantTestOut)
def test_assistant(body: AdminAssistantIn, request: Request, _: int = Depends(admin_user)) -> AdminAssistantTestOut:
    return _service(request).test_assistant(body)


@router.get("/system", response_model=AdminSystemOut)
def system(request: Request, _: int = Depends(admin_user)) -> AdminSystemOut:
    return _service(request).system()
