import io

from PIL import Image, ImageOps

from app.shared.errors import BadRequestError

MAX_PHOTO_BYTES = 5 * 1024 * 1024
MAX_PHOTO_PIXELS = 16_000_000
ALLOWED_CONTENT_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})
# What the bytes really are decides the stored type, not the client's header.
_FORMAT_TYPES = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}

Image.MAX_IMAGE_PIXELS = MAX_PHOTO_PIXELS


def require_image(content: bytes, content_type: str) -> None:
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise BadRequestError("file is not an image")
    if not content or len(content) > MAX_PHOTO_BYTES:
        raise BadRequestError("file is not an image")
    try:
        with Image.open(io.BytesIO(content)) as image:
            if image.format not in _FORMAT_TYPES:
                raise BadRequestError("file is not an image")
            image.load()
            width, height = image.size
            if width < 1 or height < 1 or width * height > MAX_PHOTO_PIXELS:
                raise BadRequestError("file is not an image")
    except BadRequestError:
        raise
    except Exception as exc:
        raise BadRequestError("file is not an image") from exc


def clean_image(content: bytes, content_type: str) -> tuple[str, bytes]:
    """Validate, then re-encode so EXIF (GPS, device, time) and text chunks are gone.

    The orientation tag is applied to the pixels first so photos stay upright.
    Returns the real content type and the cleaned bytes.
    """
    require_image(content, content_type)
    try:
        with Image.open(io.BytesIO(content)) as original:
            fmt = original.format
            icc = original.info.get("icc_profile")
            image = ImageOps.exif_transpose(original)
            params: dict = {}
            if fmt == "JPEG":
                if image.mode not in ("RGB", "L"):
                    image = image.convert("RGB")
                params = {"quality": 90, "optimize": True}
            elif fmt == "WEBP":
                params = {"quality": 90}
            if icc:
                params["icc_profile"] = icc
            out = io.BytesIO()
            image.save(out, format=fmt, **params)
    except Exception as exc:
        raise BadRequestError("file is not an image") from exc
    cleaned = out.getvalue()
    if len(cleaned) > MAX_PHOTO_BYTES:
        raise BadRequestError("file is not an image")
    return _FORMAT_TYPES[fmt], cleaned
