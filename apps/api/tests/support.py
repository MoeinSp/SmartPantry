from fastapi.testclient import TestClient

from app.main import create_app
from app.shared.users import DEMO_EMAIL, DEMO_PASSWORD


def signed_in_client() -> TestClient:
    client = TestClient(create_app(repository="memory"))
    response = client.post(
        "/api/identity/login",
        json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD},
    )
    assert response.status_code == 200
    client.headers["Authorization"] = f"Bearer {response.json()['access_token']}"
    return client
