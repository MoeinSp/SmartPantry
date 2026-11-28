from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.support import new_user_client, signed_in_client

from app.modules.assistant.contracts import ModelReply, ToolCall, ToolSpec
from app.modules.assistant.models import RuleChatModel, guest_count
from app.modules.assistant.schemas import ChatIn, ChatMessage
from app.modules.assistant.service import AssistantService


def _chat(client: TestClient, text: str) -> dict:
    response = client.post("/api/assistant/chat", json={"messages": [{"role": "user", "content": text}]})
    assert response.status_code == 200, response.text
    return response.json()


def _meal_count(client: TestClient) -> int:
    return client.get("/api/planner/week").json()["meal_count"]


# ---- the offline rule model ----------------------------------------------


def test_guest_count_reads_persian_digits_and_words() -> None:
    assert guest_count("لیست خرید مهمانی ۸ نفره") == 8
    assert guest_count("برای 12 نفر") == 12
    assert guest_count("مهمانی هشت نفره داریم") == 8
    assert guest_count("دوازده نفر مهمان") == 12
    assert guest_count("چی بپزم؟") is None


@pytest.mark.parametrize(
    ("text", "tool"),
    [
        ("با این موجودی چی بپزم؟", "suggest_recipes"),
        ("برای هفته برنامهٔ غذایی بچین", "plan_week"),
        ("از برنامهٔ هفته لیست خرید بساز", "week_to_shopping"),
        ("لیست خرید مهمانی ۸ نفره", "party_shopping_list"),
        ("چی تو موجودی دارم", "list_pantry"),
    ],
)
def test_rule_model_maps_common_asks_to_tools(text: str, tool: str) -> None:
    specs = [ToolSpec(name, "", {}, writes=False) for name in
             ("list_pantry", "suggest_recipes", "get_week", "plan_week", "week_to_shopping", "party_shopping_list")]
    reply = RuleChatModel().reply([{"role": "user", "content": text}], specs)
    assert [call.name for call in reply.calls] == [tool]


def test_rule_model_explains_itself_when_it_does_not_understand() -> None:
    reply = RuleChatModel().reply([{"role": "user", "content": "سلام"}], [])
    assert reply.calls == ()
    assert "مهمانی" in reply.text


# ---- the API: reads run, writes wait for confirmation ---------------------


def test_info_lists_tools_and_marks_the_writing_ones() -> None:
    info = signed_in_client().get("/api/assistant/info").json()
    assert info["model"] == "rules"
    assert {"plan_week", "week_to_shopping", "party_shopping_list"} == set(info["write_tools"])
    assert "suggest_recipes" in info["tools"]


def test_read_tools_run_at_once_and_make_no_proposal() -> None:
    out = _chat(signed_in_client(), "با این موجودی چی بپزم؟")
    assert out["used"] == ["suggest_recipes"]
    assert out["proposals"] == []
    assert out["reply"]


def test_plan_week_changes_nothing_until_confirmed_then_shopping_list() -> None:
    client = signed_in_client()
    out = _chat(client, "برای هفته برنامهٔ غذایی بچین")
    [proposal] = out["proposals"]
    assert proposal["tool"] == "plan_week"
    assert proposal["status"] == "pending"
    assert _meal_count(client) == 0  # the chat itself wrote nothing
    assert [row["proposal_id"] for row in client.get("/api/assistant/proposals").json()] == [proposal["proposal_id"]]

    done = client.post(f"/api/assistant/proposals/{proposal['proposal_id']}/confirm")
    assert done.status_code == 200, done.text
    assert done.json()["status"] == "done"
    assert _meal_count(client) > 0
    assert client.get("/api/assistant/proposals").json() == []

    # The acceptance path: the week, once confirmed, becomes a shopping list.
    lists_before = len(client.get("/api/shopping/lists").json())
    [shop] = _chat(client, "از برنامهٔ هفته لیست خرید بساز")["proposals"]
    assert shop["tool"] == "week_to_shopping"
    assert len(client.get("/api/shopping/lists").json()) == lists_before
    sent = client.post(f"/api/assistant/proposals/{shop['proposal_id']}/confirm").json()
    assert sent["status"] == "done", sent
    assert sent["result"]["list_id"]


def test_plan_week_works_for_a_new_user_with_an_empty_pantry() -> None:
    client = new_user_client("assistant-new@example.com")
    [proposal] = _chat(client, "برای هفته برنامهٔ غذایی بچین")["proposals"]
    done = client.post(f"/api/assistant/proposals/{proposal['proposal_id']}/confirm").json()
    assert done["status"] == "done", done
    assert _meal_count(client) > 0


def test_party_list_is_built_after_confirmation() -> None:
    client = signed_in_client()
    [proposal] = _chat(client, "لیست خرید مهمانی ۸ نفره")["proposals"]
    assert proposal["args"]["guests"] == 8
    assert "8" in proposal["summary"]
    names_before = {row["name"] for row in client.get("/api/shopping/lists").json()}
    result = client.post(f"/api/assistant/proposals/{proposal['proposal_id']}/confirm").json()
    assert result["status"] == "done", result
    lists = client.get("/api/shopping/lists").json()
    party = [row for row in lists if row["name"] not in names_before]
    assert [row["kind"] for row in party] == ["party"]
    assert result["result"]["recipes"]


def test_rejected_proposal_never_runs_and_cannot_be_confirmed() -> None:
    client = signed_in_client()
    [proposal] = _chat(client, "برای هفته برنامهٔ غذایی بچین")["proposals"]
    rejected = client.post(f"/api/assistant/proposals/{proposal['proposal_id']}/reject")
    assert rejected.json()["status"] == "rejected"
    assert client.post(f"/api/assistant/proposals/{proposal['proposal_id']}/confirm").status_code == 409
    assert _meal_count(client) == 0


def test_a_proposal_runs_only_once() -> None:
    client = signed_in_client()
    [proposal] = _chat(client, "برای هفته برنامهٔ غذایی بچین")["proposals"]
    assert client.post(f"/api/assistant/proposals/{proposal['proposal_id']}/confirm").status_code == 200
    assert client.post(f"/api/assistant/proposals/{proposal['proposal_id']}/confirm").status_code == 409


def test_proposals_are_private() -> None:
    owner = signed_in_client()
    [proposal] = _chat(owner, "برای هفته برنامهٔ غذایی بچین")["proposals"]
    other = TestClient(owner.app)
    created = other.post(
        "/api/identity/register",
        json={"email": "assistant@smartpantry.local", "password": "pantry-pass", "display_name": "دیگری"},
    )
    assert created.status_code == 200, created.text
    other.headers["Authorization"] = f"Bearer {created.json()['access_token']}"
    assert other.post(f"/api/assistant/proposals/{proposal['proposal_id']}/confirm").status_code == 404
    assert other.get("/api/assistant/proposals").json() == []


def test_last_message_must_be_the_users() -> None:
    client = signed_in_client()
    response = client.post("/api/assistant/chat", json={"messages": [{"role": "assistant", "content": "سلام"}]})
    # The app maps BadRequestError to 422 with a Persian message.
    assert response.status_code == 422


# ---- the service with fakes ------------------------------------------------


class _ScriptedModel:
    available = True

    def __init__(self, calls: list[ToolCall]) -> None:
        self._calls = calls

    def reply(self, messages: list[dict[str, Any]], tools: list[ToolSpec]) -> ModelReply:
        if messages[-1]["role"] == "tool":
            return ModelReply(text="باشه")
        return ModelReply(text="", calls=tuple(self._calls))


class _BrokenToolbox:
    def specs(self) -> list[ToolSpec]:
        return [ToolSpec("boom", "", {}, writes=True)]

    def run(self, user_id: int, name: str, args: dict[str, Any]) -> dict[str, Any]:
        raise RuntimeError("database went away")

    def describe(self, user_id: int, name: str, args: dict[str, Any]) -> str:
        return "boom"


def test_unexpected_error_marks_the_proposal_failed_not_stuck() -> None:
    service = AssistantService(_ScriptedModel([ToolCall("c1", "boom", {})]), _BrokenToolbox(), "fake")
    out = service.chat(1, ChatIn(messages=[ChatMessage(role="user", content="go")]))
    proposal_id = out.proposals[0].proposal_id
    with pytest.raises(RuntimeError):
        service.confirm(1, proposal_id)
    assert service.pending(1) == []
    assert service._proposals[proposal_id].status == "failed"


def test_unknown_tools_from_the_model_are_ignored() -> None:
    service = AssistantService(_ScriptedModel([ToolCall("c1", "drop_tables", {})]), _BrokenToolbox(), "fake")
    out = service.chat(1, ChatIn(messages=[ChatMessage(role="user", content="go")]))
    assert out.proposals == []
    assert out.used == []
