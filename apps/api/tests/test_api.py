from fastapi.testclient import TestClient

from app.main import create_app
from app.modules.registry import MODULES


def test_health() -> None:
    response = TestClient(create_app()).get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "checks": {"database": "skipped"}}


def test_architecture_lists_modules_in_dependency_order() -> None:
    response = TestClient(create_app()).get("/architecture")
    assert response.status_code == 200
    body = response.json()
    assert body["style"] == "modular-monolith"
    assert body["client"] == "react-capacitor"
    assert [module["name"] for module in body["modules"]] == [module.name for module in MODULES]


def test_each_module_exposes_its_boundary() -> None:
    client = TestClient(create_app())
    for module in MODULES:
        response = client.get(f"/api/{module.name}/boundary")
        assert response.status_code == 200
        assert response.json()["owns"] == list(module.owns)
        assert response.json()["depends_on"] == list(module.depends_on)
