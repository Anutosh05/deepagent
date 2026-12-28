from fastapi.testclient import TestClient
from backend.api.app import create_app


def test_model_profiles_and_direct_test(tmp_path):
    path = tmp_path / "profiles.sqlite"
    with TestClient(create_app(path), base_url="http://127.0.0.1:8000") as client:
        response = client.post("/api/model-profiles", json={"name":"Demo", "config":{"mode":"scripted","api_key":"secret-value"}})
        assert response.status_code == 201
        assert "secret-value" not in response.text
        run = client.post("/api/model-profiles/test", json={"config":{"mode":"scripted"}, "prompt":"Hello"})
        assert run.status_code == 200
        assert run.json()["content"]
    with TestClient(create_app(path), base_url="http://127.0.0.1:8000") as client:
        assert client.get("/api/model-profiles").json()[0]["name"] == "Demo"
