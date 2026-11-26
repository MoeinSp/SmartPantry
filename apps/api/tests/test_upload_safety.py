import io

import pytest
from PIL import Image

from app.modules.media.memory import MemoryPhotoStore
from app.modules.media.images import MAX_PHOTO_BYTES
from app.modules.media.service import MediaService
from app.shared.errors import BadRequestError


def _jpeg_with_exif() -> bytes:
    image = Image.new("RGB", (40, 20), "red")
    exif = Image.Exif()
    exif[0x010F] = "SpyCam"  # Make
    exif[0x0112] = 6  # Orientation: rotate 90
    exif[0x8825] = {1: "N", 2: (35.0, 41.0, 0.0)}  # GPS
    out = io.BytesIO()
    image.save(out, format="JPEG", exif=exif)
    return out.getvalue()


def _png() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (8, 8), "blue").save(out, format="PNG")
    return out.getvalue()


def test_exif_is_stripped_and_orientation_applied():
    store = MemoryPhotoStore()
    raw = _jpeg_with_exif()
    assert Image.open(io.BytesIO(raw)).getexif()
    photo = MediaService(store).save(1, "image/jpeg", raw)
    stored = store.get(photo.photo_id)
    with Image.open(io.BytesIO(stored.content)) as image:
        assert not image.getexif()
        assert "exif" not in image.info
        assert image.size == (20, 40)


def test_stored_type_follows_the_bytes_not_the_header():
    store = MemoryPhotoStore()
    photo = MediaService(store).save(1, "image/jpeg", _png())
    assert photo.content_type == "image/png"


@pytest.mark.parametrize(
    "content_type, content",
    [
        ("application/pdf", _png()),
        ("image/png", b"%PDF-1.4 not an image"),
        ("image/png", b""),
        ("image/png", b"\x89PNG" + b"0" * (MAX_PHOTO_BYTES + 1)),
    ],
)
def test_bad_uploads_are_refused(content_type, content):
    with pytest.raises(BadRequestError):
        MediaService(MemoryPhotoStore()).save(1, content_type, content)
