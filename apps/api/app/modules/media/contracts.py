from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class StoredPhoto:
    photo_id: int
    user_id: int
    content_type: str
    content: bytes


class PhotoStore(Protocol):
    def save(self, user_id: int, content_type: str, content: bytes) -> StoredPhoto:
        """Store one image and return its id."""

    def get(self, photo_id: int) -> StoredPhoto | None:
        """One photo, or None when the id is unknown."""
