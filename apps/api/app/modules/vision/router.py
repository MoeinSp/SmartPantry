from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.modules.vision.contracts import DetectionKind
from app.modules.vision.service import InspectionOut, VisionService
from app.shared.errors import BadRequestError, NotFoundError
from app.shared.module_routes import attach_boundary
from app.shared.users import current_user

router = APIRouter()
attach_boundary(router, "vision")


class InspectionIn(BaseModel):
    photo_id: int
    kind: DetectionKind


def _service(request: Request) -> VisionService:
    return request.app.state.vision


@router.post("/inspections", response_model=InspectionOut)
def inspect(
    body: InspectionIn,
    request: Request,
    user_id: int = Depends(current_user),
) -> InspectionOut:
    try:
        return _service(request).inspect(user_id, body.photo_id, body.kind)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=exc.detail) from exc
    except BadRequestError as exc:
        raise HTTPException(status_code=422, detail=exc.detail) from exc
