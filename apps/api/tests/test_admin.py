from typing import get_args

from fastapi.testclient import TestClient

from app.modules.admin.schemas import Category, Unit
from app.modules.catalog.contracts import CATEGORIES, UNITS
from app.shared.users import DEMO_USER_ID
from tests.support import signed_in_client


def _admin_client() -> TestClient:
    client = signed_in_client()
    client.app.state.admin._accounts.set_admin(DEMO_USER_ID, True)
    return client


def _register(client: TestClient, email: str, name: str = "Someone") -> int:
    other = TestClient(client.app)
    response = other.post(
        "/api/identity/register",
        json={"email": email, "password": "someone-password-1", "display_name": name},
    )
    assert response.status_code == 200, response.text
    return response.json()["user_id"]


def test_admin_routes_need_an_admin_account() -> None:
    client = signed_in_client()
    assert client.get("/api/identity/me").json()["is_admin"] is False
    assert client.get("/api/admin/overview").status_code == 403
    assert client.put("/api/admin/stores/1/prices/1", json={"unit_price": "1"}).status_code == 403

    anonymous = TestClient(client.app)
    assert anonymous.get("/api/admin/overview").status_code == 401


def test_overview_counts_accounts_stores_and_prices() -> None:
    client = _admin_client()
    assert client.get("/api/identity/me").json()["is_admin"] is True
    _register(client, "fresh@example.com")

    body = client.get("/api/admin/overview").json()

    assert body["users_total"] == 2
    assert body["users_today"] == 2
    assert body["stores"] == 3
    assert body["prices"] > 0
    assert body["shared_ingredients"] > 0


def test_a_price_set_by_the_admin_is_what_every_user_sees() -> None:
    client = _admin_client()
    rows = client.get("/api/admin/stores/1/prices").json()
    rice = next(row for row in rows if row["name_en"] == "rice")

    saved = client.put(f"/api/admin/stores/1/prices/{rice['ingredient_id']}", json={"unit_price": "275.5"})

    assert saved.status_code == 200, saved.text
    assert saved.json()["unit_price"] == "275.5"
    public = client.get("/api/shopping/stores/1/prices").json()
    assert next(row for row in public if row["ingredient_id"] == rice["ingredient_id"])["unit_price"] == "275.5"


def test_bulk_prices_are_all_or_nothing_and_null_removes_one() -> None:
    client = _admin_client()
    rows = client.get("/api/admin/stores/2/prices").json()
    priced = [row for row in rows if row["unit_price"] is not None]
    first, second = priced[0], priced[1]

    refused = client.put(
        "/api/admin/stores/2/prices",
        json={"prices": [{"ingredient_id": first["ingredient_id"], "unit_price": "1"}, {"ingredient_id": 999999, "unit_price": "1"}]},
    )
    assert refused.status_code == 422
    after = {row["ingredient_id"]: row["unit_price"] for row in client.get("/api/admin/stores/2/prices").json()}
    assert after[first["ingredient_id"]] == first["unit_price"]

    done = client.put(
        "/api/admin/stores/2/prices",
        json={"prices": [{"ingredient_id": first["ingredient_id"], "unit_price": "99"}, {"ingredient_id": second["ingredient_id"], "unit_price": None}]},
    )
    assert done.json() == {"saved": 1, "removed": 1}
    after = {row["ingredient_id"]: row["unit_price"] for row in client.get("/api/admin/stores/2/prices").json()}
    assert after[first["ingredient_id"]] == "99"
    assert after[second["ingredient_id"]] is None


def test_negative_price_and_unknown_store_are_refused() -> None:
    client = _admin_client()
    assert client.put("/api/admin/stores/1/prices/1", json={"unit_price": "-5"}).status_code == 422
    assert client.get("/api/admin/stores/4040/prices").status_code == 404


def test_stores_can_be_added_renamed_and_removed() -> None:
    client = _admin_client()
    made = client.post("/api/admin/stores", json={"name": "  اسنپ‌مارکت  ", "chain_brand": ""})
    assert made.status_code == 201, made.text
    store = made.json()
    assert store == {"store_id": store["store_id"], "name": "اسنپ‌مارکت", "chain_brand": None, "price_count": 0}

    renamed = client.patch(f"/api/admin/stores/{store['store_id']}", json={"name": "اکالا", "chain_brand": "اکالا"})
    assert renamed.json()["name"] == "اکالا"
    assert any(row["name"] == "اکالا" for row in client.get("/api/shopping/stores").json())

    assert client.delete(f"/api/admin/stores/{store['store_id']}").status_code == 204
    assert client.delete(f"/api/admin/stores/{store['store_id']}").status_code == 404


def test_shared_ingredients_can_be_added_and_edited() -> None:
    client = _admin_client()
    body = {"name_fa": "زرشک", "name_en": "barberry", "category": "spice", "unit": "g", "default_shelf_life_days": 365}
    made = client.post("/api/admin/ingredients", json=body)
    assert made.status_code == 201, made.text
    item = made.json()

    edited = client.put(f"/api/admin/ingredients/{item['ingredient_id']}", json={**body, "calories_per_unit": "3.16"})
    assert edited.json()["calories_per_unit"] == "3.16"
    catalog = client.get("/api/catalog/ingredients").json()
    assert any(row["ingredient_id"] == item["ingredient_id"] and row["name_fa"] == "زرشک" for row in catalog)

    assert client.post("/api/admin/ingredients", json={**body, "unit": "box"}).status_code == 422


def test_users_can_be_searched_promoted_and_deleted() -> None:
    client = _admin_client()
    other = _register(client, "sara@example.com", "Sara")

    found = client.get("/api/admin/users", params={"q": "sara"}).json()
    assert found["total"] == 1
    assert found["items"][0]["user_id"] == other

    assert client.patch(f"/api/admin/users/{other}", json={"is_admin": True}).json()["is_admin"] is True
    assert client.delete(f"/api/admin/users/{other}").status_code == 204
    assert client.get("/api/admin/users", params={"q": "sara"}).json()["total"] == 0


def test_an_admin_cannot_lock_themself_out() -> None:
    client = _admin_client()
    assert client.patch(f"/api/admin/users/{DEMO_USER_ID}", json={"is_admin": False}).status_code == 422
    assert client.delete(f"/api/admin/users/{DEMO_USER_ID}").status_code == 422
    assert client.get("/api/admin/overview").status_code == 200


def test_admin_category_and_unit_lists_match_the_catalog() -> None:
    assert set(get_args(Category)) == set(CATEGORIES)
    assert set(get_args(Unit)) == set(UNITS)


# ---- phase two: shared recipes, finding admins, assistant settings, system ------

from app.modules.admin.contracts import AdminEnv, LlmConnection  # noqa: E402
from app.modules.admin.service import AdminService, _needle  # noqa: E402
from app.modules.admin.settings import MemorySettingsStore  # noqa: E402
from app.modules.catalog.seed_data import BY_KEY  # noqa: E402

_RECIPE = {
    "title": "املت آزمایشی",
    "servings": 2,
    "difficulty": "easy",
    "steps": [{"body": "تخم‌مرغ را بزن."}, {"body": "بپز.", "timer_sec": 300}],
    "tags": ["breakfast"],
    "items": [{"ingredient_id": BY_KEY["egg"].ingredient_id, "qty": "2"}],
}


def test_shared_recipes_need_an_admin() -> None:
    client = signed_in_client()
    assert client.get("/api/admin/recipes").status_code == 403
    assert client.post("/api/admin/recipes", json=_RECIPE).status_code == 403


def test_admin_adds_edits_and_removes_a_shared_recipe_every_user_sees() -> None:
    client = _admin_client()
    before = len(client.get("/api/admin/recipes").json())

    made = client.post("/api/admin/recipes", json=_RECIPE)
    assert made.status_code == 201, made.text
    recipe_id = made.json()["recipe_id"]
    assert made.json()["is_custom"] is False

    other = TestClient(client.app)
    joined = other.post("/api/identity/register", json={"email": "reader@example.com", "password": "reader-password-1", "display_name": "Reader"})
    assert joined.status_code == 200, joined.text
    other.headers["Authorization"] = f"Bearer {joined.json()['access_token']}"
    seen = other.get(f"/api/recipes/{recipe_id}")
    assert seen.status_code == 200 and seen.json()["title"] == "املت آزمایشی"
    # A shared recipe still cannot be changed through the personal routes.
    assert other.put(f"/api/recipes/{recipe_id}", json=_RECIPE).status_code == 422

    rows = client.get("/api/admin/recipes").json()
    assert len(rows) == before + 1
    row = next(item for item in rows if item["recipe_id"] == recipe_id)
    assert row["ingredients"] == 1 and row["steps"] == 2

    edited = client.put(f"/api/admin/recipes/{recipe_id}", json={**_RECIPE, "title": "املت ۲", "servings": 4})
    assert edited.status_code == 200, edited.text
    assert other.get(f"/api/recipes/{recipe_id}").json()["title"] == "املت ۲"

    assert client.delete(f"/api/admin/recipes/{recipe_id}").status_code == 204
    assert other.get(f"/api/recipes/{recipe_id}").status_code == 404
    assert client.delete(f"/api/admin/recipes/{recipe_id}").status_code == 404


def test_shared_recipes_refuse_personal_ingredients_and_photos() -> None:
    client = _admin_client()
    mine = client.post("/api/catalog/ingredients", json={"name_fa": "ادویهٔ من", "category": "spice", "unit": "g"})
    assert mine.status_code in (200, 201), mine.text
    body = {**_RECIPE, "items": [{"ingredient_id": mine.json()["ingredient_id"], "qty": "1"}]}
    assert client.post("/api/admin/recipes", json=body).status_code == 422
    assert client.post("/api/admin/recipes", json={**_RECIPE, "photo_id": 1}).status_code == 404


def test_an_admin_is_found_by_any_form_of_their_number_or_email() -> None:
    assert _needle("۰۹۱۲ ۳۴۵ ۶۷۸۹") == "9123456789"
    assert _needle("+98 912-345-6789") == "9123456789"
    assert _needle("00989123456789") == "9123456789"
    assert _needle("Ali@Example.com ") == "Ali@Example.com"

    client = _admin_client()
    user_id = _register(client, "friend@example.com", "Friend")
    found = client.get("/api/admin/users", params={"q": "FRIEND@example.com"}).json()
    assert [row["user_id"] for row in found["items"]] == [user_id]

    assert client.patch(f"/api/admin/users/{user_id}", json={"is_admin": True}).status_code == 200
    admins = client.get("/api/admin/users", params={"admins": True}).json()
    assert {row["user_id"] for row in admins["items"]} == {DEMO_USER_ID, user_id}


def _service(probe=None, env: AdminEnv | None = None) -> AdminService:
    client = _admin_client()
    real = client.app.state.admin
    return AdminService(real._accounts, real._stores, real._catalog, real._usage, MemorySettingsStore(), env, probe)


def test_assistant_uses_env_then_the_panel_and_never_returns_the_key() -> None:
    env = AdminEnv(llm_base_url="https://env.example/v1", llm_api_key="env-secret-1234", llm_model="env-model")
    service = _service(env=env)
    assert service.assistant().source == "env"
    assert service.assistant_connection() == LlmConnection("https://env.example/v1", "env-secret-1234", "env-model")

    from app.modules.admin.schemas import AdminAssistantIn

    out = service.set_assistant(AdminAssistantIn(mode="llm", base_url="https://p.example/v1/chat/completions/", model="m1", api_key="panel-secret-9876"))
    assert out.source == "panel" and out.mode == "llm"
    assert out.base_url == "https://p.example/v1"
    assert out.key_hint == "…9876" and "panel-secret" not in out.model_dump_json()

    # Blank key keeps the saved one; rules turns the model off; env goes back.
    assert service.set_assistant(AdminAssistantIn(mode="llm", model="m2")).model == "m2"
    assert service.assistant_connection().api_key == "panel-secret-9876"
    assert service.set_assistant(AdminAssistantIn(mode="rules")).mode == "rules"
    assert service.assistant_connection() is None
    assert service.set_assistant(AdminAssistantIn(mode="env")).source == "env"


def test_assistant_settings_are_checked() -> None:
    client = _admin_client()
    missing = client.put("/api/admin/settings/assistant", json={"mode": "llm", "base_url": "https://x.example/v1"})
    assert missing.status_code == 422
    bad = client.put("/api/admin/settings/assistant", json={"mode": "llm", "base_url": "ftp://x", "model": "m", "api_key": "k"})
    assert bad.status_code == 422
    assert client.get("/api/admin/settings/assistant").json()["mode"] == "rules"


def test_assistant_test_reports_success_and_failure() -> None:
    from urllib.error import HTTPError

    from app.modules.admin.schemas import AdminAssistantIn

    calls: list[LlmConnection] = []

    def ok(connection: LlmConnection) -> str:
        calls.append(connection)
        return "سلام!"

    result = _service(ok).test_assistant(AdminAssistantIn(mode="llm", base_url="https://p.example/v1", model="m", api_key="k"))
    assert result.ok and result.reply == "سلام!" and calls[0].base_url == "https://p.example/v1"

    def refused(_: LlmConnection) -> str:
        raise HTTPError("https://p.example", 401, "no", None, None)

    failed = _service(refused).test_assistant(AdminAssistantIn(mode="llm", base_url="https://p.example/v1", model="m", api_key="k"))
    assert not failed.ok and "401" in failed.message

    from urllib.error import URLError

    def refused_port(_: LlmConnection) -> str:
        raise URLError(ConnectionRefusedError(10061, "refused"))

    closed = _service(refused_port).test_assistant(AdminAssistantIn(mode="llm", base_url="https://p.example/v1", model="m", api_key="k"))
    assert not closed.ok and "اتصال را نپذیرفت" in closed.message


def test_the_assistant_follows_the_panel_while_running() -> None:
    from app.modules.assistant.models import LlmConfig, SwitchableChatModel

    config: list[LlmConfig | None] = [None]
    posted: list[str] = []

    def post(url, body, headers, timeout):
        posted.append(url)
        return {"choices": [{"message": {"content": "از مدل"}}]}

    model = SwitchableChatModel(lambda: config[0], post=post)
    assert model.name == "rules"
    assert model.reply([{"role": "user", "content": "سلام"}], []).text  # the rules answer
    config[0] = LlmConfig("https://p.example/v1", "k", "m")
    assert model.name == "llm"
    assert model.reply([{"role": "user", "content": "سلام"}], []).text == "از مدل"
    assert posted == ["https://p.example/v1/chat/completions"]

    def broken(*_):
        raise TimeoutError

    fallback = SwitchableChatModel(lambda: LlmConfig("https://p.example/v1", "k", "m"), post=broken)
    assert fallback.reply([{"role": "user", "content": "سلام"}], []).text  # rules, not an error


def test_system_page_reports_versions_and_sms() -> None:
    client = _admin_client()
    body = client.get("/api/admin/system").json()
    assert body["repository"] == "memory"
    assert body["assistant_mode"] == "rules"
    assert body["uptime_sec"] >= 0
    assert set(body) >= {"version", "database", "sms_configured", "sms_day", "db_bytes"}
    assert signed_in_client().get("/api/admin/system").status_code == 403
