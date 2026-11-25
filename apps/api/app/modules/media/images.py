import io

from PIL import Image

from app.shared.errors import BadRequestError

MAX_PHOTO_BYTES = 5 * 1024 * 1024
MAX_PHOTO_PIXELS = 16_000_000
ALLOWED_CONTENT_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})


def require_image(content: bytes, content_type: str) -> None:
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise BadRequestError("file is not an image")
    if not content or len(content) > MAX_PHOTO_BYTES:
        raise BadRequestError("file is not an image")
    try:
        with Image.open(io.BytesIO(content)) as image:
            Image.MAX_IMAGE_PIXELS = MAX_PHOTO_PIXELS
            image.load()
            width, height = image.size
            if width < 1 or height < 1 or width * height > MAX_PHOTO_PIXELS:
                raise BadRequestError("file is not an image")
    except BadRequestError:
        raise
    except Exception as exc:
        raise BadRequestError("file is not an image") from exc
