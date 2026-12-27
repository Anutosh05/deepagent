import sqlite3

from fastapi.testclient import TestClient

from backend.agent_profiles import AgentProfileStore
from backend.api.app import create_app
from backend.config import AgentProfileWrite


def test_profile_survives_reopen_without_credentials(tmp_path):
    path = tmp_path / "profiles.sqlite"
    store = AgentProfileStore(path)
    saved = store.save(AgentProfileWrite(name=" Order agent ", description="Reviews orders",
        config={"scenario": "calculator", "system_prompt": "Review orders", "api_key": "private-key-value"}))
    reopened = AgentProfileStore(path)
    assert reopened.get(saved["id"])["name"] == "Order agent"
    assert reopened.list()[0]["config"]["system_prompt"] == "Review orders"
    assert "api_key" not in reopened.list()[0]["config"]
    with sqlite3.connect(path) as db:
        raw = db.execute("SELECT config FROM agent_profiles").fetchone()[0]
    assert "private-key-value" not in raw and "api_key" not in raw


def test_profile_api_crud_across_restarts(tmp_path):
    path = tmp_path / "profiles.sqlite"
    body = {"name": "Support", "description": "Order support", "config": {"tools": ["local"]}}
    with TestClient(create_app(path), base_url="http://127.0.0.1:8000") as client:
        response = client.post("/api/agent-profiles", json=body)
        assert response.status_code == 201
        profile_id = response.json()["id"]
        assert client.post("/api/agent-profiles", json=body).status_code == 409
    with TestClient(create_app(path), base_url="http://127.0.0.1:8000") as client:
        assert client.get("/api/agent-profiles").json()[0]["id"] == profile_id
        body["description"] = "Updated description"
        assert client.put(f"/api/agent-profiles/{profile_id}", json=body).json()["description"] == "Updated description"
        assert client.delete(f"/api/agent-profiles/{profile_id}").status_code == 200
        assert client.get(f"/api/agent-profiles/{profile_id}").status_code == 404
