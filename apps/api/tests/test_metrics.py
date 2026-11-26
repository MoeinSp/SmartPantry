from fastapi.testclient import TestClient

from app.main import create_app
from app.shared.observability import RequestMetrics


def _bearer(value: str) -> dict:
    return {"Authorization": " ".join(["Bearer", value])}


def test_render_counts_requests_by_route_template_and_buckets_latency():
    metrics = RequestMetrics()
    metrics.started()
    metrics.finished("GET", "/api/pantry/items/{item_id}", 200, 0.03)
    metrics.started()
    metrics.finished("GET", "/api/pantry/items/{item_id}", 200, 0.3)
    text = metrics.render()
    labels = 'method="GET",route="/api/pantry/items/{item_id}"'
    assert f'smartpantry_http_requests_total{{{labels},status="200"}} 2' in text
    assert f'smartpantry_http_request_duration_seconds_bucket{{{labels},le="0.05"}} 1' in text
    assert f'smartpantry_http_request_duration_seconds_bucket{{{labels},le="0.5"}} 2' in text
    assert f'smartpantry_http_request_duration_seconds_bucket{{{labels},le="+Inf"}} 2' in text
    assert f"smartpantry_http_request_duration_seconds_count{{{labels}}} 2" in text
    assert "smartpantry_http_requests_in_progress 0" in text


def test_label_values_are_escaped():
    metrics = RequestMetrics()
    metrics.started()
    metrics.finished("GET", 'a"b', 200, 0.001)
    assert 'route="a\\"b"' in metrics.render()


def test_metrics_endpoint_uses_route_templates_not_raw_paths():
    client = TestClient(create_app(repository="memory"))
    client.get("/version")
    client.get("/no/such/path/123")
    response = client.get("/metrics")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    assert 'route="/version",status="200"' in response.text
    assert 'route="unmatched",status="404"' in response.text
    assert "/no/such/path/123" not in response.text


def test_metrics_token_is_required_when_set(monkeypatch):
    monkeypatch.setenv("METRICS_TOKEN", "scrape-secret")
    client = TestClient(create_app(repository="memory"))
    assert client.get("/metrics").status_code == 401
    assert client.get("/metrics", headers=_bearer("wrong")).status_code == 401
    assert client.get("/metrics", headers=_bearer("scrape-secret")).status_code == 200


def test_metrics_hidden_in_production_without_token(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("AUTH_SECRET", "x" * 40)
    monkeypatch.delenv("METRICS_TOKEN", raising=False)
    client = TestClient(create_app(repository="memory"))
    assert client.get("/metrics").status_code == 404
