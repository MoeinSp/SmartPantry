"""Swappable OCR providers. Each one turns image bytes into plain text lines.

- ``tesseract``: the Tesseract CLI with the Persian model (``fas+eng``). Used in the
  Linux Docker image.
- ``llm``: an OpenAI-compatible vision endpoint, as a second option.
- ``winrt``: Windows OCR, for Windows development only.
- ``auto``: the first of tesseract, winrt that is installed.
- ``none``: no OCR. Inspections come back empty and the user types the items.
"""

import base64
import json
import logging
import shutil
import subprocess
import urllib.request
from collections.abc import Callable
from typing import Literal

from app.modules.vision.ocr import OcrTextReader, worth_reading

OcrProviderName = Literal["auto", "tesseract", "llm", "winrt", "none"]

_log = logging.getLogger(__name__)

_LLM_PROMPT = (
    "This is a photo of a Persian grocery receipt or product label. "
    "Copy the printed text line by line, exactly as written, keeping Persian words "
    "and the numbers on each line. Return only the text, with no explanation."
)


class TesseractReader:
    """Runs the ``tesseract`` binary. ``fas`` needs the tesseract-ocr-fas package."""

    def __init__(self, languages: str = "fas+eng", binary: str | None = None, timeout: float = 30) -> None:
        self._binary = binary or shutil.which("tesseract")
        self._languages = languages
        self._timeout = timeout

    @property
    def available(self) -> bool:
        return self._binary is not None

    def read(self, content: bytes) -> str:
        if not worth_reading(content):
            return ""
        if self._binary is None:
            raise RuntimeError("tesseract is not installed")
        # psm 6: one uniform block of text, which suits receipts.
        done = subprocess.run(
            [self._binary, "stdin", "stdout", "-l", self._languages, "--psm", "6"],
            input=content,
            capture_output=True,
            timeout=self._timeout,
            check=False,
        )
        if done.returncode != 0:
            raise RuntimeError(done.stderr.decode("utf-8", "replace")[:200] or "tesseract failed")
        return done.stdout.decode("utf-8", "replace").strip()


Post = Callable[[str, dict, dict[str, str], float], dict]


def _post_json(url: str, body: dict, headers: dict[str, str], timeout: float) -> dict:
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", **headers},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310 - configured URL
        return json.loads(response.read().decode("utf-8"))


class LlmVisionReader:
    """Asks an OpenAI-compatible chat endpoint with image input to transcribe the photo."""

    def __init__(
        self,
        base_url: str | None,
        api_key: str | None,
        model: str,
        timeout: float = 60,
        post: Post = _post_json,
    ) -> None:
        self._url = None if not base_url else base_url.rstrip("/") + "/chat/completions"
        self._key = api_key
        self._model = model
        self._timeout = timeout
        self._post = post

    @property
    def available(self) -> bool:
        return self._url is not None and bool(self._key)

    def read(self, content: bytes) -> str:
        if not worth_reading(content):
            return ""
        if not self.available or self._url is None:
            raise RuntimeError("llm vision is not configured")
        image = base64.b64encode(content).decode("ascii")
        mime = "image/jpeg" if content.startswith(b"\xff\xd8") else "image/png"
        reply = self._post(
            self._url,
            {
                "model": self._model,
                "temperature": 0,
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": _LLM_PROMPT},
                            {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{image}"}},
                        ],
                    }
                ],
            },
            {"Authorization": f"Bearer {self._key}"},
            self._timeout,
        )
        try:
            return str(reply["choices"][0]["message"]["content"] or "").strip()
        except (KeyError, IndexError, TypeError) as exc:
            raise RuntimeError("unexpected llm reply") from exc


class NoReader:
    available = False

    def read(self, content: bytes) -> str:
        raise RuntimeError("ocr is turned off")


def build_reader(
    name: OcrProviderName,
    *,
    tesseract_languages: str = "fas+eng",
    llm_base_url: str | None = None,
    llm_api_key: str | None = None,
    llm_model: str = "gpt-4o-mini",
):
    """The configured provider. ``auto`` prefers Tesseract, then Windows OCR."""
    if name == "none":
        return NoReader()
    if name == "llm":
        return LlmVisionReader(llm_base_url, llm_api_key, llm_model)
    if name == "tesseract":
        return TesseractReader(tesseract_languages)
    if name == "winrt":
        return OcrTextReader()
    tesseract = TesseractReader(tesseract_languages)
    if tesseract.available:
        return tesseract
    winrt = OcrTextReader()
    if winrt.available:
        return winrt
    llm = LlmVisionReader(llm_base_url, llm_api_key, llm_model)
    if llm.available:
        return llm
    _log.info("no ocr provider is installed; inspections will be empty")
    return NoReader()


def provider_label(reader) -> str:
    return {
        TesseractReader: "tesseract",
        LlmVisionReader: "llm",
        OcrTextReader: "winrt",
    }.get(type(reader), "none")
