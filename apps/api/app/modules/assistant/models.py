"""Chat models for the assistant.

- ``OpenAiChatModel``: any OpenAI-compatible chat endpoint with tool calling.
- ``RuleChatModel``: no network. Understands the common requests from keywords,
  so the assistant still works (and tests run) without an LLM.
- ``SwitchableChatModel``: asks for the connection on every turn (the admin
  panel can change it while the app runs) and falls back to the rules.
"""

import json
import logging
import re
import urllib.request
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from app.modules.assistant.contracts import ModelReply, ToolCall, ToolSpec

Post = Callable[[str, dict, dict[str, str], float], dict]

logger = logging.getLogger(__name__)

_PERSIAN_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_WORD_NUMBERS = {
    "دو": 2, "سه": 3, "چهار": 4, "پنج": 5, "شش": 6, "هفت": 7, "هشت": 8, "نه": 9, "ده": 10,
    "دوازده": 12, "پانزده": 15, "بیست": 20,
}


def _post_json(url: str, body: dict, headers: dict[str, str], timeout: float) -> dict:
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", **headers},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310 - configured URL
        return json.loads(response.read().decode("utf-8"))


class OpenAiChatModel:
    def __init__(self, base_url: str | None, api_key: str | None, model: str, timeout: float = 60, post: Post = _post_json) -> None:
        self._url = None if not base_url else base_url.rstrip("/") + "/chat/completions"
        self._key = api_key
        self._model = model
        self._timeout = timeout
        self._post = post

    @property
    def available(self) -> bool:
        return self._url is not None and bool(self._key)

    def reply(self, messages: list[dict[str, Any]], tools: list[ToolSpec]) -> ModelReply:
        if not self.available or self._url is None:
            raise RuntimeError("assistant model is not configured")
        body: dict[str, Any] = {"model": self._model, "temperature": 0.3, "messages": messages}
        if tools:
            # Some endpoints refuse an empty tools list, so it is only sent with tools in it.
            body["tools"] = [
                {
                    "type": "function",
                    "function": {"name": spec.name, "description": spec.description, "parameters": spec.parameters},
                }
                for spec in tools
            ]
        raw = self._post(self._url, body, {"Authorization": f"Bearer {self._key}"}, self._timeout)
        try:
            message = raw["choices"][0]["message"]
        except (KeyError, IndexError, TypeError) as exc:
            raise RuntimeError("unexpected model reply") from exc
        calls = []
        for item in message.get("tool_calls") or []:
            function = item.get("function") or {}
            try:
                args = json.loads(function.get("arguments") or "{}")
            except json.JSONDecodeError:
                args = {}
            calls.append(ToolCall(str(item.get("id") or uuid.uuid4().hex), str(function.get("name") or ""), args if isinstance(args, dict) else {}))
        return ModelReply(text=str(message.get("content") or "").strip(), calls=tuple(calls))


def guest_count(text: str) -> int | None:
    normal = text.translate(_PERSIAN_DIGITS)
    found = re.search(r"(\d{1,2})\s*(?:نفر|نفره|مهمان)", normal)
    if found:
        return int(found.group(1))
    for word, value in sorted(_WORD_NUMBERS.items(), key=lambda item: -len(item[0])):
        if re.search(rf"{word}\s*(?:نفر|نفره|مهمان)", normal):
            return value
    return None


@dataclass(frozen=True)
class LlmConfig:
    base_url: str
    api_key: str
    model: str


class SwitchableChatModel:
    """The LLM while one is configured, else the rules. A failing LLM turn is
    answered by the rules too, so the assistant never goes silent."""

    available = True

    def __init__(self, config: Callable[[], LlmConfig | None], post: Post = _post_json, timeout: float = 45) -> None:
        self._config = config
        self._rules = RuleChatModel()
        self._post = post
        self._timeout = timeout

    @property
    def name(self) -> str:
        return "llm" if self._current() is not None else "rules"

    def reply(self, messages: list[dict[str, Any]], tools: list[ToolSpec]) -> ModelReply:
        config = self._current()
        if config is None:
            return self._rules.reply(messages, tools)
        model = OpenAiChatModel(config.base_url, config.api_key, config.model, self._timeout, self._post)
        try:
            return model.reply(messages, tools)
        except Exception:  # noqa: BLE001 - an outage falls back to the offline rules
            logger.warning("assistant model failed; answering with the rules", exc_info=True)
            return self._rules.reply(messages, tools)

    def _current(self) -> LlmConfig | None:
        try:
            return self._config()
        except Exception:  # noqa: BLE001 - unreadable settings mean no LLM
            logger.warning("could not read the assistant settings", exc_info=True)
            return None


class RuleChatModel:
    """Keyword intents for the three common asks, then a plain summary of what
    the tools returned. Good enough offline; an LLM replaces it when configured."""

    available = True

    def reply(self, messages: list[dict[str, Any]], tools: list[ToolSpec]) -> ModelReply:
        last = messages[-1] if messages else {}
        if last.get("role") == "tool":
            return ModelReply(text=_summarise(messages))
        text = str(last.get("content") or "")
        names = {spec.name for spec in tools}
        call = _intent(text, names)
        if call is None:
            return ModelReply(
                text="می‌توانم پیشنهاد بدهم با موجودیات چه بپزی، برنامهٔ غذایی هفته را بچینم، "
                "یا برای مهمانی لیست خرید بسازم. مثلاً بنویس «برای ۸ نفر مهمانی لیست خرید بساز»."
            )
        return ModelReply(text="", calls=(call,))


def _intent(text: str, names: set[str]) -> ToolCall | None:
    def call(name: str, args: dict[str, Any]) -> ToolCall | None:
        return ToolCall(uuid.uuid4().hex, name, args) if name in names else None

    guests = guest_count(text)
    if "مهمان" in text or guests is not None:
        return call("party_shopping_list", {"guests": guests or 8})
    if ("لیست" in text or "خرید" in text) and "هفته" in text:
        return call("week_to_shopping", {})
    if "برنامه" in text or "هفته" in text:
        return call("plan_week", {"slots": ["lunch", "dinner"], "servings": 2})
    if "موجود" in text and ("چی" in text or "چه" in text) and "بپز" not in text:
        return call("list_pantry", {})
    if "بپز" in text or "پیشنهاد" in text or "غذا" in text:
        return call("suggest_recipes", {"limit": 5})
    return None


def _summarise(messages: list[dict[str, Any]]) -> str:
    results = []
    for message in reversed(messages):
        if message.get("role") != "tool":
            break
        try:
            results.append(json.loads(message.get("content") or "{}"))
        except json.JSONDecodeError:
            continue
    for result in results:
        if "proposal" in result:
            return f"پیشنهادم: {result['proposal']}. اگر موافقی تأیید کن."
        if "recipes" in result:
            rows = result["recipes"]
            if not rows:
                return "با موجودی فعلی دستور مناسبی پیدا نکردم."
            lines = [f"• {row['title']} ({round(float(row['match']))}٪ مواد را داری)" for row in rows]
            return "با موجودیات این‌ها را می‌توانی بپزی:\n" + "\n".join(lines)
        if "stocks" in result:
            rows = result["stocks"]
            if not rows:
                return "یخچال خالی است."
            return "در موجودی داری: " + "، ".join(f"{row['name']} {row['quantity']}" for row in rows[:15])
        if "days" in result:
            return f"این هفته {result.get('meal_count', 0)} وعده برنامه داری."
    return "انجام شد."
