"""The chat loop. The model may call read tools freely; a write tool is never
run here. It becomes a pending proposal that only ``confirm`` executes, so
nothing in the user's data changes without their tap."""

import json
import threading
import uuid
from typing import Any

from app.modules.assistant.contracts import ChatModel, Proposal, ToolCall, Toolbox
from app.modules.assistant.schemas import AssistantInfo, ChatIn, ChatOut, ProposalOut
from app.shared.errors import BadRequestError, ConflictError, NotFoundError

_MAX_ROUNDS = 4
_MAX_PENDING_PER_USER = 20

SYSTEM_PROMPT = (
    "تو دستیار آشپزخانهٔ اپ SmartPantry هستی و فارسی، کوتاه و دوستانه جواب می‌دهی. "
    "فقط از ابزارهای داده‌شده برای خواندن موجودی، دستورها و برنامهٔ غذایی استفاده کن و چیزی از خودت نساز. "
    "ابزارهایی که داده را تغییر می‌دهند فوراً اجرا نمی‌شوند: به کاربر بگو چه پیشنهاد کرده‌ای تا تأیید کند."
)


class AssistantService:
    def __init__(self, model: ChatModel, tools: Toolbox, model_name: str) -> None:
        self._model = model
        self._tools = tools
        self._model_name = model_name
        self._lock = threading.Lock()
        self._proposals: dict[str, Proposal] = {}

    def info(self) -> AssistantInfo:
        specs = self._tools.specs()
        return AssistantInfo(
            model=getattr(self._model, "name", self._model_name),
            tools=[spec.name for spec in specs],
            write_tools=[spec.name for spec in specs if spec.writes],
        )

    def chat(self, user_id: int, body: ChatIn) -> ChatOut:
        if body.messages[-1].role != "user":
            raise BadRequestError("آخرین پیام باید از کاربر باشد")
        specs = {spec.name: spec for spec in self._tools.specs()}
        messages: list[dict[str, Any]] = [{"role": "system", "content": SYSTEM_PROMPT}]
        messages += [{"role": item.role, "content": item.content} for item in body.messages]
        proposals: list[Proposal] = []
        used: list[str] = []
        text = ""
        for _ in range(_MAX_ROUNDS):
            try:
                reply = self._model.reply(messages, list(specs.values()))
            except Exception as exc:  # noqa: BLE001 - a model outage should read as a message
                raise ConflictError("دستیار الان در دسترس نیست") from exc
            text = reply.text
            calls = [call for call in reply.calls if call.name in specs]
            if not calls:
                break
            messages.append(_assistant_turn(reply.text, calls))
            for call in calls:
                if specs[call.name].writes:
                    proposal = self._propose(user_id, call)
                    proposals.append(proposal)
                    output: dict[str, Any] = {"proposal": proposal.summary, "proposal_id": proposal.proposal_id}
                else:
                    used.append(call.name)
                    output = self._safe_run(user_id, call)
                messages.append({"role": "tool", "tool_call_id": call.call_id, "content": json.dumps(output, ensure_ascii=False, default=str)})
        if not text and proposals:
            text = "پیشنهادم آماده است. اگر موافقی تأیید کن."
        return ChatOut(
            reply=text or "متوجه نشدم؛ دوباره بپرس.",
            proposals=[_out(item) for item in proposals],
            used=used,
            model=self._model_name,
        )

    def pending(self, user_id: int) -> list[ProposalOut]:
        with self._lock:
            rows = [row for row in self._proposals.values() if row.user_id == user_id and row.status == "pending"]
        return [_out(row) for row in rows]

    def confirm(self, user_id: int, proposal_id: str) -> ProposalOut:
        proposal = self._claim(user_id, proposal_id)
        try:
            proposal.result = self._tools.run(user_id, proposal.tool, proposal.args)
            proposal.status = "done"
        except (BadRequestError, NotFoundError, ConflictError) as exc:
            proposal.status = "failed"
            proposal.result = {"error": exc.detail}
        except Exception:
            # Never leave a proposal stuck in "running" after an unexpected error.
            proposal.status = "failed"
            proposal.result = {"error": "اجرای پیشنهاد ناموفق بود"}
            raise
        return _out(proposal)

    def reject(self, user_id: int, proposal_id: str) -> ProposalOut:
        proposal = self._claim(user_id, proposal_id)
        proposal.status = "rejected"
        return _out(proposal)

    # ---- helpers -----------------------------------------------------------

    def _propose(self, user_id: int, call: ToolCall) -> Proposal:
        try:
            summary = self._tools.describe(user_id, call.name, call.args)
        except (BadRequestError, NotFoundError) as exc:
            summary = f"انجام‌شدنی نیست: {exc.detail}"
        proposal = Proposal(uuid.uuid4().hex, user_id, call.name, dict(call.args), summary)
        with self._lock:
            mine = [row for row in self._proposals.values() if row.user_id == user_id and row.status == "pending"]
            for stale in mine[: max(0, len(mine) - _MAX_PENDING_PER_USER + 1)]:
                self._proposals.pop(stale.proposal_id, None)
            self._proposals[proposal.proposal_id] = proposal
        return proposal

    def _claim(self, user_id: int, proposal_id: str) -> Proposal:
        with self._lock:
            proposal = self._proposals.get(proposal_id)
            if proposal is None or proposal.user_id != user_id:
                raise NotFoundError("proposal not found")
            if proposal.status != "pending":
                raise ConflictError("این پیشنهاد قبلاً بررسی شده")
            # Claimed under the lock, so a double tap runs it once.
            proposal.status = "running"
        return proposal

    def _safe_run(self, user_id: int, call: ToolCall) -> dict[str, Any]:
        try:
            return self._tools.run(user_id, call.name, call.args)
        except (BadRequestError, NotFoundError, ConflictError) as exc:
            return {"error": exc.detail}


def _assistant_turn(text: str, calls: list[ToolCall]) -> dict[str, Any]:
    return {
        "role": "assistant",
        "content": text or None,
        "tool_calls": [
            {
                "id": call.call_id,
                "type": "function",
                "function": {"name": call.name, "arguments": json.dumps(call.args, ensure_ascii=False)},
            }
            for call in calls
        ],
    }


def _out(proposal: Proposal) -> ProposalOut:
    return ProposalOut(
        proposal_id=proposal.proposal_id,
        tool=proposal.tool,
        summary=proposal.summary,
        status=proposal.status,
        args=proposal.args,
        result=proposal.result,
    )
