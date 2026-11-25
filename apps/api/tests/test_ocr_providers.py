import io

from PIL import Image

from app.modules.vision.providers import LlmVisionReader, NoReader, build_reader, provider_label


def _png() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (64, 64), "white").save(buffer, format="PNG")
    return buffer.getvalue()


def test_llm_reader_sends_the_image_and_reads_the_reply() -> None:
    calls: list[tuple[str, dict, dict]] = []

    def post(url: str, body: dict, headers: dict, timeout: float) -> dict:
        calls.append((url, body, headers))
        return {"choices": [{"message": {"content": " شیر 2\n"}}]}

    reader = LlmVisionReader("https://llm.example/v1/", "key", "vision-model", post=post)
    assert reader.available
    assert reader.read(_png()) == "شیر 2"
    url, body, headers = calls[0]
    assert url == "https://llm.example/v1/chat/completions"
    assert body["model"] == "vision-model"
    assert body["messages"][0]["content"][1]["image_url"]["url"].startswith("data:image/png;base64,")
    assert headers["Authorization"] == "Bearer key"


def test_unconfigured_llm_and_none_provider() -> None:
    assert not LlmVisionReader(None, None, "m").available
    assert isinstance(build_reader("none"), NoReader)
    assert provider_label(build_reader("none")) == "none"
    assert provider_label(build_reader("llm", llm_base_url="https://x/v1", llm_api_key="k")) == "llm"
