from contextlib import AbstractContextManager
from pathlib import Path

import psycopg

from app.modules.media.contracts import StoredPhoto
from app.shared.db import connect


class PostgresPhotoStore:
    def __init__(self, database_url: str, directory: Path) -> None:
        self._database_url = database_url
        self._directory = directory

    def save(self, user_id: int, content_type: str, content: bytes) -> StoredPhoto:
        self._directory.mkdir(parents=True, exist_ok=True)
        query = """
            INSERT INTO media.photos (user_id, storage_key, content_type)
            VALUES (%(user_id)s, %(storage_key)s, %(content_type)s)
            RETURNING photo_id
        """
        with self._connect() as conn:
            photo_id = conn.execute(
                query,
                {
                    "user_id": user_id,
                    "storage_key": "pending",
                    "content_type": content_type,
                },
            ).fetchone()["photo_id"]
            key = f"{photo_id}"
            conn.execute(
                "UPDATE media.photos SET storage_key = %(key)s WHERE photo_id = %(photo_id)s",
                {"key": key, "photo_id": photo_id},
            )
        path = self._directory / key
        path.write_bytes(content)
        return StoredPhoto(photo_id, user_id, content_type, content)

    def get(self, photo_id: int) -> StoredPhoto | None:
        query = """
            SELECT photo_id, user_id, storage_key, content_type
            FROM media.photos
            WHERE photo_id = %(photo_id)s
        """
        with self._connect() as conn:
            row = conn.execute(query, {"photo_id": photo_id}).fetchone()
        if row is None:
            return None
        path = self._directory / row["storage_key"]
        if not path.is_file():
            return None
        return StoredPhoto(row["photo_id"], row["user_id"], row["content_type"], path.read_bytes())

    def _connect(self) -> AbstractContextManager[psycopg.Connection]:
        return connect(self._database_url)
