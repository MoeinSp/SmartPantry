"""Meal plan routes. Domain errors map to 404 / 422 / 409 in the app-wide handlers."""

from datetime import date

from fastapi import APIRouter, Depends, Query, Request

from app.modules.planner.schemas import AutoFillIn, EntryIn, EntryOut, EntryPatch, ToShoppingIn, ToShoppingOut, WeekOut
from app.modules.planner.service import PlannerService
from app.shared.module_routes import attach_boundary
from app.shared.users import current_user, household_reader, household_writer

router = APIRouter()
attach_boundary(router, "planner")


def _service(request: Request) -> PlannerService:
    return request.app.state.planner


@router.get("/week", response_model=WeekOut)
def week(
    request: Request,
    start: date | None = Query(default=None),
    user_id: int = Depends(household_reader),
) -> WeekOut:
    return _service(request).week(user_id, start)


@router.delete("/week", response_model=WeekOut)
def clear_week(
    request: Request,
    start: date | None = Query(default=None),
    user_id: int = Depends(household_writer),
) -> WeekOut:
    return _service(request).clear(user_id, start)


@router.post("/week/autofill", response_model=WeekOut)
def autofill(request: Request, body: AutoFillIn, user_id: int = Depends(household_writer)) -> WeekOut:
    return _service(request).autofill(user_id, body)


@router.post("/week/shopping", response_model=ToShoppingOut, status_code=201)
def to_shopping(request: Request, body: ToShoppingIn, user_id: int = Depends(household_writer)) -> ToShoppingOut:
    return _service(request).to_shopping(user_id, body)


@router.post("/entries", response_model=EntryOut, status_code=201)
def add_entry(request: Request, body: EntryIn, user_id: int = Depends(household_writer)) -> EntryOut:
    return _service(request).add(user_id, body)


@router.patch("/entries/{entry_id}", response_model=EntryOut)
def update_entry(request: Request, entry_id: int, body: EntryPatch, user_id: int = Depends(household_writer)) -> EntryOut:
    return _service(request).update(user_id, entry_id, body)


@router.delete("/entries/{entry_id}", response_model=EntryOut)
def remove_entry(request: Request, entry_id: int, user_id: int = Depends(household_writer)) -> EntryOut:
    return _service(request).remove(user_id, entry_id)
