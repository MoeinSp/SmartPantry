from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile

from app.shared.users import current_user
from app.modules.media.service import MediaService, PhotoOut
from app.shared.errors import BadRequestError
from app.shared.module_routes import attach_boundary

router = APIRouter()
attach_boundary(router, "media")


def _service(request: Request) -> MediaService:
    return request.app.state.media


@router.post("/photos", response_model=PhotoOut)
async def upload_photo(
    request: Request,
    file: UploadFile = File(),
    user_id: int = Depends(current_user),
) -> PhotoOut:
    content = await file.read()
    content_type = file.content_type or ""
    try:
        return _service(request).save(user_id, content_type, content)
    except BadRequestError as exc:
        raise HTTPException(status_code=422, detail=exc.detail) from exc
