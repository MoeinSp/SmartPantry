import io

from PIL import Image

from app.modules.media.images import require_image


class OcrTextReader:
    """Reads words printed on a photo. A tiny or unreadable image yields no text."""

    def __init__(self) -> None:
        self._engine = _load_engine()

    @property
    def available(self) -> bool:
        return self._engine is not None

    def read(self, content: bytes) -> str:
        if not _worth_reading(content):
            return ""
        if self._engine is None:
            raise RuntimeError("ocr engine is not available")
        return self._engine(content).strip()


def _worth_reading(content: bytes) -> bool:
    try:
        require_image(content, _content_type(content))
        with Image.open(io.BytesIO(content)) as image:
            width, height = image.size
    except Exception:
        return False
    return width >= 32 and height >= 32


def _content_type(content: bytes) -> str:
    if content.startswith(b"\xff\xd8"):
        return "image/jpeg"
    if content.startswith(b"RIFF") and content[8:12] == b"WEBP":
        return "image/webp"
    return "image/png"


def _load_engine():
    try:
        from winrt.windows.globalization import Language
        from winrt.windows.graphics.imaging import BitmapDecoder
        from winrt.windows.media.ocr import OcrEngine
        from winrt.windows.storage.streams import DataWriter, InMemoryRandomAccessStream
    except Exception:
        return None

    def recognize(content: bytes) -> str:
        import asyncio

        async def run() -> str:
            stream = InMemoryRandomAccessStream()
            writer = DataWriter(stream)
            writer.write_bytes(bytearray(content))
            await writer.store_async()
            writer.detach_stream()
            stream.seek(0)
            decoder = await BitmapDecoder.create_async(stream)
            bitmap = await decoder.get_software_bitmap_async()
            languages = list(OcrEngine.available_recognizer_languages)
            if not any(language.language_tag == "fa-IR" for language in languages):
                persian = OcrEngine.try_create_from_language(Language("fa-IR"))
                if persian is not None:
                    languages = [Language("fa-IR"), *languages]
            lines: list[str] = []
            seen: set[str] = set()
            for language in languages:
                engine = OcrEngine.try_create_from_language(language)
                if engine is None:
                    continue
                result = await engine.recognize_async(bitmap)
                recognized = [line.text for line in result.lines] if result.lines else [result.text]
                for line in recognized:
                    text = (line or "").strip()
                    if text and text not in seen:
                        seen.add(text)
                        lines.append(text)
            return "\n".join(lines)

        return asyncio.run(run())

    return recognize
