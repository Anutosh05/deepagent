from fastapi.testclient import TestClient
from backend.api.app import create_app
from backend.config import SessionConfig
from backend.runtime import Lab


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


def test_saved_model_reference_resolves_key_and_protects_it(tmp_path, monkeypatch):
    captured = []
    async def configure(self, config):
        captured.append(config)
        return {"session_id": "test", "graph": {}, "warnings": []}
    monkeypatch.setattr(Lab, "configure", configure)
    path = tmp_path / "profiles.sqlite"
    with TestClient(create_app(path), base_url="http://127.0.0.1:7986") as client:
        response = client.post("/api/model-profiles", json={
            "name": "Azure test", "config": {"mode": "azure", "azure_endpoint": "https://example.openai.azure.com",
            "azure_deployment": "deployment-one", "api_key": "private-test-key"}})
        assert response.status_code == 201
        model = response.json()
        assert model["has_key"] and "private-test-key" not in response.text
        assert b"private-test-key" not in (tmp_path / "model_profiles.sqlite").read_bytes()
        agent = client.post("/api/agent-profiles", json={"name": "Agent", "config": {"model_profile_id": model["id"]}})
        assert agent.status_code == 201
        assert client.delete("/api/model-profiles/" + model["id"]).status_code == 409
        result = client.post("/api/sessions", json={"model_profile_id": model["id"], "mode": "scripted"})
        assert result.status_code == 200
        assert captured[0].mode == "azure"
        assert captured[0].azure_deployment == "deployment-one"
        assert captured[0].api_key.get_secret_value() == "private-test-key"
    with TestClient(create_app(path), base_url="http://127.0.0.1:7986") as client:
        result = client.post("/api/sessions", json={"model_profile_id": model["id"]})
        assert result.status_code == 200
        assert captured[-1].api_key.get_secret_value() == "private-test-key"


def test_unknown_model_reference_is_rejected(tmp_path):
    with TestClient(create_app(tmp_path / "profiles.sqlite"), base_url="http://127.0.0.1:7986") as client:
        assert client.post("/api/sessions", json={"model_profile_id": "missing"}).status_code == 404
