import json
import sys
import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore
from backend.config import TraceOptions, SessionConfig
from backend.debugging.deep_trace import TraceLog, TraceArchive, TraceScope, Snapshot
from backend.runtime import Lab
from backend.tools.local import calculate


def test_snapshot_redacts_and_limits():
    snapshot = Snapshot(TraceOptions(enabled=True, max_depth=3, max_string=256), ["private-value"])
    value = {"api_key": "abc", "text": "private-value", "nested": []}
    value["nested"].append(value)
    result = snapshot.value(value)
    assert result["api_key"] == "[REDACTED]"
    assert result["text"] == "[REDACTED]"
    assert "$ref" in result["nested"][0]


def test_python_trace_and_archive(tmp_path):
    options = TraceOptions(enabled=True, max_events=100, max_megabytes=8)
    log = TraceLog(tmp_path / "trace.jsonl", options)
    prior = sys.gettrace()
    with TraceScope(log):
        assert calculate.func(3, 4) == 12
    assert sys.gettrace() is prior
    log.close()
    archive = TraceArchive(log.path)
    events = archive.page()["events"]
    assert any(e["kind"] == "python_frame" and "calculate" in e["data"]["function"] for e in events)
    assert archive.status()["closed"]


@pytest.mark.asyncio
async def test_model_tool_and_graph_boundaries(tmp_path):
    lab = Lab(InMemorySaver(), InMemoryStore())
    lab.trace_dir = tmp_path
    session = await lab.configure(SessionConfig(scenario="calculator", tools=["local"]))
    rid = lab.start(session["session_id"], "trace-test", {"messages": [{"role": "user", "content": "Calculate"}]},
                    TraceOptions(enabled=True, python_lines=False))
    await lab.runs[rid].task
    run = lab.runs[rid]
    assert run.status == "finished"
    events = run.trace.page(0, 500)["events"]
    kinds = {e["kind"] for e in events}
    assert {"model_call", "model_result", "tool_call", "tool_result", "graph_values"} <= kinds
    assert {"graph_tasks", "graph_checkpoints"} <= kinds
    assert "96" in json.dumps(events)


def test_trace_limits_filter_and_redaction(tmp_path):
    log = TraceLog(tmp_path / "limited.jsonl",
                   TraceOptions(enabled=True, max_events=100, max_megabytes=1), ["secret-value"])
    for i in range(100):
        log.record("python_frame", {"index": i}, "python")
    log.record("model_call", {"authorization": "Bearer secret-value", "message": "secret-value"})
    log.close()
    assert log.status()["stopped"]["python"] == "event limit reached"
    page = log.page(kind="model_call", query="REDACTED")
    assert len(page["events"]) == 1
    assert "secret-value" not in json.dumps(page)
    assert TraceArchive(log.path).page(kind="model_call")["events"] == page["events"]


@pytest.mark.asyncio
async def test_maximum_trace_does_not_break_run(tmp_path):
    lab = Lab(InMemorySaver(), InMemoryStore())
    lab.trace_dir = tmp_path
    session = await lab.configure(SessionConfig(scenario="calculator", tools=["local"]))
    rid = lab.start(session["session_id"], "max-trace", {"messages": [{"role": "user", "content": "Calculate"}]},
                    TraceOptions(enabled=True, python_lines=True, max_events=100, max_megabytes=8))
    await lab.runs[rid].task
    run = lab.runs[rid]
    assert run.status == "finished"
    assert run.trace.status()["counts"]["python"] > 0
    assert run.trace.page(kind="model_call")["events"]


@pytest.mark.asyncio
async def test_trace_api_can_read_and_download_archive(tmp_path):
    import httpx
    from backend.api.app import create_app
    app = create_app()
    lab = Lab(InMemorySaver(), InMemoryStore())
    lab.trace_dir = tmp_path
    app.state.lab = lab
    rid = "a" * 32
    log = TraceLog(tmp_path / (rid + ".jsonl"), TraceOptions(enabled=True), metadata={"run_id": rid})
    log.record("model_call", {"messages": ["hello"]})
    log.close()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1:8000") as client:
        page = await client.get(f"/api/traces/{rid}", params={"kind": "model_call"})
        assert page.status_code == 200
        assert page.json()["events"][0]["data"]["messages"] == ["hello"]
        download = await client.get(f"/api/traces/{rid}/download")
        assert download.status_code == 200
        assert '"model_call"' in download.text
        assert (await client.get("/api/traces/not-a-run")).status_code == 404
