"""Tools the assistant may use, and the model client it talks to.

The assistant module imports no other module. The composition root hands it a
``Toolbox`` that wraps the app's own services. Read tools run at once. Write
tools never run inside a chat: they come back as proposals the user confirms.
"""

from dataclasses import dataclass, field
from typing import Any, Literal, Protocol


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    parameters: dict[str, Any]
    writes: bool
    # How a proposal reads to the user, e.g. "برنامهٔ هفته را بچین".
    label: str = ""


@dataclass
class Proposal:
    proposal_id: str
    user_id: int
    tool: str
    args: dict[str, Any]
    summary: str
    status: Literal["pending", "running", "done", "rejected", "failed"] = "pending"
    result: dict[str, Any] = field(default_factory=dict)


class Toolbox(Protocol):
    def specs(self) -> list[ToolSpec]: ...

    def run(self, user_id: int, name: str, args: dict[str, Any]) -> dict[str, Any]: ...

    def describe(self, user_id: int, name: str, args: dict[str, Any]) -> str: ...


@dataclass(frozen=True)
class ToolCall:
    call_id: str
    name: str
    args: dict[str, Any]


@dataclass(frozen=True)
class ModelReply:
    text: str
    calls: tuple[ToolCall, ...] = ()


class ChatModel(Protocol):
    available: bool

    def reply(self, messages: list[dict[str, Any]], tools: list[ToolSpec]) -> ModelReply: ...
