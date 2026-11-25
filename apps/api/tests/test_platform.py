import json
import logging

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.shared.config import APP_VERSION, Settings
from app.shared.observability import JsonFormatter
from tests.support import signed_in_client


def test_version_reports_app_version() -> None:
    body = TestClient(create_app(repository="memory")).get("/version").json()
    assert body["version"] == APP_VERSION
    assert body["repository"] == "memory"


def test_request_id_is_generated_and_echoed() -> None:
    client = TestClient(create_app(repository="memory"))
    generated = client.get("/health").headers["X-Request-ID"]
    assert len(generated) == 32
    assert client.get("/health", headers={"X-Request-ID": "abc-123"}).headers["X-Request-ID"] == "abc-123"


def test_errors_share_one_shape() -> None:
    client = TestClient(create_app(repository="memory"))
    response = client.get("/api/pantry/stocks", headers={"X-Request-ID": "rid-1"})
    assert response.status_code == 401
    assert response.json() == {"detail": "وارد حساب شو", "code": "unauthorized", "request_id": "rid-1"}

    missing = client.get("/api/catalog/ingredients/999999")
    assert missing.status_code == 404
    assert missing.json()["code"] == "not_found"


def test_validation_errors_do_not_echo_input() -> None:
    client = TestClient(create_app(repository="memory"))
    response = client.post("/api/identity/login", json={"email": "x@y.z"})
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "invalid_input"
    assert all(set(err) == {"loc", "msg", "type"} for err in body["detail"])


def test_list_pagination_sort_and_total_count() -> None:
    client = signed_in_client()
    full = client.get("/api/catalog/ingredients")
    total = int(full.headers["X-Total-Count"])
    assert total == len(full.json()) > 3

    page = client.get("/api/catalog/ingredients", params={"limit": 2, "offset": 1, "sort": "id"})
    ids = sorted(item["ingredient_id"] for item in full.json())
    assert [item["ingredient_id"] for item in page.json()] == ids[1:3]
    assert page.headers["X-Total-Count"] == str(total)

    desc = client.get("/api/catalog/ingredients", params={"sort": "id", "order": "desc", "limit": 1})
    assert desc.json()[0]["ingredient_id"] == ids[-1]


def test_unknown_sort_key_is_rejected() -> None:
    response = signed_in_client().get("/api/pantry/stocks", params={"sort": "nope"})
    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"


def test_ingredient_search() -> None:
    client = signed_in_client()
    first = client.get("/api/catalog/ingredients").json()[0]
    found = client.get("/api/catalog/ingredients", params={"q": first["name_fa"]}).json()
    assert first["ingredient_id"] in [item["ingredient_id"] for item in found]


def test_cors_origins_come_from_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CORS_ORIGINS", "https://a.example, https://b.example")
    client = TestClient(create_app(repository="memory"))
    ok = client.get("/health", headers={"Origin": "https://b.example"})
    assert ok.headers["access-control-allow-origin"] == "https://b.example"
    blocked = client.get("/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in blocked.headers


def test_production_refuses_default_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.delenv("AUTH_SECRET", raising=False)
    with pytest.raises(ValueError):
        Settings(_env_file=None)
    monkeypatch.setenv("AUTH_SECRET", "x" * 40)
    assert Settings(_env_file=None).environment == "production"


def test_json_log_line() -> None:
    record = logging.LogRecord("smartpantry", logging.INFO, __file__, 1, "سلام", None, None)
    record.request_id = "rid"
    record.status = 200
    line = json.loads(JsonFormatter().format(record))
    assert line["msg"] == "سلام" and line["request_id"] == "rid" and line["status"] == 200
