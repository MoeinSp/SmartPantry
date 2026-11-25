from pydantic import BaseModel

from app.modules.media.contracts import PhotoStore
from app.modules.media.images import require_image


class PhotoOut(BaseModel):
    photo_id: int
    content_type: str


class MediaService:
    def __init__(self, photos: PhotoStore) -> None:
        self._photos = photos

    def save(self, user_id: int, content_type: str, content: bytes) -> PhotoOut:
        require_image(content, content_type)
        photo = self._photos.save(user_id, content_type, content)
        return PhotoOut(photo_id=photo.photo_id, content_type=photo.content_type)
