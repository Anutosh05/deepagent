"""Exercise the dashboard API against a real loopback MCP server and temporary databases."""
import json
import shutil
import socket
import threading
import time
from contextlib import closing
from uuid import uuid4

import pytest
import uvicorn
from fastapi.testclient import TestClient

import backend.agents.factory as factory
import backend.api.app as api
import backend.mcp.client as transport
import backend.persistence as business
from backend.mcp.server import mcp
from backend.presets import PRESETS


@pytest.fixture(scope="module")
def dashboard(tmp_path_factory):
    root = tmp_path_factory.mktemp("dashboard")
    shutil.copytree(factory.ROOT / "resources", root / "resources")
    with pytest.MonkeyPatch.context() as patch, socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        sock.listen()
        patch.setattr(transport, "MCP_URL", f"http://127.0.0.1:{sock.getsockname()[1]}/mcp")
        patch.setattr(business, "DATA", root / "data")
        patch.setattr(factory, "ROOT", root)
        patch.setattr(api, "ROOT", root)
        server = uvicorn.Server(uvicorn.Config(mcp.streamable_http_app(), log_config=None, ws="none"))
        worker = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        worker.start()
        try:
            deadline = time.monotonic() + 10
            while not server.started:
                assert worker.is_alive() and time.monotonic() < deadline, "MCP startup failed"
                time.sleep(0.02)
            with TestClient(api.create_app(), base_url="http://127.0.0.1:7986") as client:
                client.app.state.lab.trace_dir = root / "traces"
                yield client
        finally:
            server.should_exit = True
            worker.join(5)


def start(client, scenario):
    config = client.get("/api/presets").json()[scenario]
    session = client.post("/api/sessions", json=config).raise_for_status().json()
    assert not session["warnings"]
    return {"session_id": session["session_id"], "thread_id": uuid4().hex}


def execute(client, context, decision=None):
    if decision:
        response = client.post("/api/resume", json={**context, "decisions": [decision]})
    else:
        response = client.post("/api/runs", json={**context, "message": "Run the experiment"})
    rid = response.raise_for_status().json()["run_id"]
    base = f"/api/runs/{rid}"
    stream = client.get(base + "/events").raise_for_status()
    events = [json.loads(line[6:]) for line in stream.iter_lines() if line.startswith("data: ")]
    assert events[-1]["type"] == "end"
    assert all(event["run_id"] == rid for event in events)
    result = client.get(base + "/result").json()
    assert events[-2]["data"] == result
    assert result["error"] is None and result["flow_capture"]["complete"]
    archive = client.get(f"/api/run-history/{rid}/download").raise_for_status().json()
    assert archive["run"]["thread_id"] == context["thread_id"]
    assert archive["run"]["result"] == result
    rows = [event["data"] for event in events if event["type"] == "flow"]
    assert rows == archive["events"]
    assert all(row["run_id"] == rid for row in rows)
    assert rows[0]["kind"] == "run_started" and rows[-1]["kind"] == "run_finished"
    return result, rows


def tickets():
    with closing(business.connect()) as db:
        return set(db.execute("SELECT request_id FROM tickets").fetchall())


EXPECTED = {
    "basic": "Deep Agents lab assistant", "calculator": "96", "parallel": "calculate: 30",
    "planning": "Review order", "files": "Sample notes", "large": "Record 0:",
    "order": "Asha", "knowledge": "three days", "delegation": "Asha", "approval": "lab-ticket-001",
    "full": "lab-full-001", "retry": "Recovered", "filter": "processing", "memory": "Loaded /reference/AGENTS.md",
    "skills": "Look up the order using get_order", "store": "Shared note", "structured": "ORD-100",
    "compiled": "Compiled review completed", "routing": "/memories/note.txt",
}


@pytest.mark.parametrize("scenario", [*PRESETS, "retry"])
def test_preset(dashboard, scenario):
    context = start(dashboard, scenario)
    before = tickets()
    result, rows = execute(dashboard, context)
    if scenario in ("approval", "full"):
        assert result["status"] == "interrupted" and result["answer"] is None
        assert tickets() == before
        assert not any(r["kind"] == "tool_call" and r["payload"]["tool_call"]["name"] == "create_ticket"
                       for r in rows)
        result, resumed = execute(dashboard, context, {"type": "approve"})
        rows.extend(resumed)
        assert {r[0] for r in tickets() - before} == {EXPECTED[scenario]}
    else:
        assert tickets() == before
    assert result["status"] == "finished"
    assert EXPECTED[scenario] in str(result["answer"] or result["structured"])
    calls = [r for r in rows if r["kind"] == "tool_call"]
    prompts = [r["payload"] for r in rows if r["kind"] == "model_call"]
    if scenario in ("delegation", "full"):
        child = [r for r in calls if r["namespace"]]
        assert [r["payload"]["tool_call"]["name"] for r in child] == ["get_order"]
        assert "Asha" in next(t["content"] for t in result["tools"] if t["name"] == "task")
    elif scenario == "retry":
        assert [r["kind"] for r in rows if r["kind"] in ("tool_call", "tool_error", "tool_result")] == [
            "tool_call", "tool_error", "tool_call", "tool_result"]
        assert calls[0]["tool_call_id"] == calls[1]["tool_call_id"]
        assert calls[0]["call_id"] != calls[1]["call_id"]
    elif scenario == "parallel":
        assert [str(t["content"]) for t in result["tools"]] == ["12", "30"]
        assert len({r["task_id"] for r in calls}) == 2
    elif scenario == "filter":
        assert prompts and all("create_ticket" not in str(p["tools"]) for p in prompts)
    elif scenario in ("memory", "skills"):
        marker = "Lab instructions" if scenario == "memory" else "order-review"
        assert marker in str(prompts[0]["system_message"])
    elif scenario == "large":
        assert "Record 299:" in result["tools"][0]["content"]


def test_rejection_does_not_write(dashboard):
    context = start(dashboard, "approval")
    before = tickets()
    assert execute(dashboard, context)[0]["status"] == "interrupted"
    result, rows = execute(dashboard, context, {"type": "reject", "message": "Not authorized"})
    assert result["status"] == "finished" and "Not authorized" in result["answer"]
    assert not any(r["kind"] == "tool_call" for r in rows)
    assert tickets() == before


def test_mcp_reads_and_manual_write_guard(dashboard):
    assert "get_order" in {t["name"] for t in dashboard.get("/api/mcp/tools").json()}
    protocol = dashboard.get("/api/mcp/protocol").raise_for_status().json()
    assert "review_order" in str(protocol["prompts"]) and "lab://policies/orders" in str(protocol["resources"])
    read = {"name": "get_order", "arguments": {"order_id": "ORD-101"}}
    assert "Ravi" in dashboard.post("/api/mcp/invoke", json=read).raise_for_status().text
    assert dashboard.post("/api/mcp/invoke", json={"name": "create_ticket"}).status_code == 400


def test_unavailable_mcp_blocks_required_steps_only(dashboard, monkeypatch):
    async def unavailable(**kwargs):
        raise ConnectionError

    monkeypatch.setattr("backend.runtime.discover_tools", unavailable)
    config = {"scenario": "order", "tools": ["mcp"]}
    response = dashboard.post("/api/sessions", json=config)
    assert response.status_code == 400 and "get_order" in response.json()["detail"]
    config["scenario"] = "basic"
    assert dashboard.post("/api/sessions", json=config).raise_for_status().json()["warnings"]
