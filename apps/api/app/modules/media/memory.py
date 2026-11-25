from app.modules.media.contracts import StoredPhoto


class MemoryPhotoStore:
    def __init__(self) -> None:
        self._photos: dict[int, StoredPhoto] = {}
        self._next_id = 1

    def save(self, user_id: int, content_type: str, content: bytes) -> StoredPhoto:
        photo = StoredPhoto(self._next_id, user_id, content_type, content)
        self._photos[photo.photo_id] = photo
        self._next_id += 1
        return photo

    def get(self, photo_id: int) -> StoredPhoto | None:
        return self._photos.get(photo_id)
