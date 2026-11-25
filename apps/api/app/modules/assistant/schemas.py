from typing import Any, Literal

from pydantic import BaseModel, Field


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=2000)


class ChatIn(BaseModel):
    # The conversation so far, oldest first; the last message is the user's.
    messages: list[ChatMessage] = Field(min_length=1, max_length=30)


class ProposalOut(BaseModel):
    proposal_id: str
    tool: str
    summary: str
    status: str
    args: dict[str, Any] = {}
    result: dict[str, Any] = {}


class ChatOut(BaseModel):
    reply: str
    proposals: list[ProposalOut] = []
    # Read tools the assistant ran for this answer, for transparency.
    used: list[str] = []
    model: str


class AssistantInfo(BaseModel):
    model: str
    tools: list[str]
    write_tools: list[str]
