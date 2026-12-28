from fastapi.testclient import TestClient
from backend.api.app import create_app


def test_run_history_survives_restart(tmp_path, monkeypatch):
    import backend.api.app as module
    monkeypatch.setattr(module, "ROOT", tmp_path)
    path = tmp_path / "profiles.sqlite"
    with TestClient(create_app(path), base_url="http://127.0.0.1:8000") as client:
        session = client.post("/api/sessions", json={"scenario":"calculator", "tools":["local"]}).json()
        run_id = client.post("/api/runs", json={"session_id":session["session_id"],
                             "thread_id":"archive-test", "message":"Calculate"}).json()["run_id"]
        assert client.get(f"/api/runs/{run_id}/events").status_code == 200
        assert client.get("/api/run-history").json()[0]["id"] == run_id
    with TestClient(create_app(path), base_url="http://127.0.0.1:8000") as client:
        assert client.get(f"/api/runs/{run_id}/result").json()["status"] == "finished"
        detail = client.get(f"/api/run-history/{run_id}").json()
        assert "api_key" not in detail["config"]
        assert detail["thread_id"] == "archive-test"
        flow = client.get(f"/api/runs/{run_id}/flow?limit=2").json()
        assert len(flow["events"]) == 2 and flow["has_more"]
        assert flow["events"][0]["kind"] == "run_started"
        export = client.get(f"/api/run-history/{run_id}/download").json()
        assert export["version"] == 1 and export["events"][0]["id"] == flow["events"][0]["id"]
        assert "api_key" not in export["run"]["config"]
        assert client.delete(f"/api/run-history/{run_id}").status_code == 200
        assert client.get(f"/api/runs/{run_id}/result").status_code == 404
