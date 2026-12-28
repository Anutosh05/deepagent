import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore
from langchain_core.messages import AIMessageChunk

from backend.config import SessionConfig
from backend.debugging.execution_flow import ExecutionFlow
from backend.runtime import Lab, Run


def test_flow_redacts_payload_and_correlates_invocations():
    flow = ExecutionFlow(["private-value"])
    first = flow.add("middleware_enter", {"call_id": "outer", "middleware": "Example",
                     "hook": "wrap_model_call", "input": {"api_key": "private-value"}})
    call = flow.add("model_call", {"call_id": "model", "parent_call_id": "outer",
                    "messages": ["private-value"]})
    result = flow.add("model_result", {"call_id": "model", "result": "done"})
    assert first["payload"]["input"]["api_key"] == "[REDACTED]"
    assert call["payload"]["messages"] == ["[REDACTED]"]
    assert {"id": first["id"], "relation": "enclosing middleware"} in call["parents"]
    assert {"id": call["id"], "relation": "same invocation"} in result["parents"]


def test_live_timeline_redacts_credentials():
    run = Run("r", "s", "t")
    run.flow = ExecutionFlow(["private-value"])
    run.record({"type": "tool_request", "arguments": {"api_key": "hidden", "text": "private-value"}})
    row = run.events[0]
    assert row["arguments"] == {"api_key": "[REDACTED]", "text": "[REDACTED]"}
    assert "private-value" not in str(row)


def test_graph_capture_limit_reports_omissions(monkeypatch):
    run = Run("r", "s", "t")
    monkeypatch.setattr("backend.runtime.FLOW_MAX_BYTES", 1)
    assert run.record_flow("run_started", {}) is None
    assert run.flow_stopped and run.flow_dropped == 1
    assert any(event["type"] == "flow_warning" for event in run.events)
    run.record_flow("run_finished", {})
    assert run.flow_dropped == 2


def test_stream_updates_one_flow_card():
    run = Run("r", "s", "t")
    meta = {"langgraph_node": "model", "langgraph_step": 1}
    run.record_message((), AIMessageChunk(content="Hello", id="m"), meta)
    run.record_message((), AIMessageChunk(content=" world", id="m"), meta)
    run.finish_messages()
    assert len(run.flow_events) == 1
    card = run.flow_events[0]
    assert card["data"]["payload"]["message"]["content"] == "Hello world"
    assert card["data"]["complete"] is True
    assert card["revision"] > card["seq"]


@pytest.mark.asyncio
async def test_real_parallel_run_records_sdk_middleware_and_tool_routes():
    lab = Lab(InMemorySaver(), InMemoryStore())
    session = await lab.configure(SessionConfig(scenario="parallel", tools=["local"], middleware=["observe", "retry"]))
    rid = lab.start(session["session_id"], "flow-test", {"messages": [{"role": "user", "content": "Calculate"}]})
    run = lab.runs[rid]
    await run.task
    assert run.status == "finished"
    rows = run.flow.rows
    assert rows[0]["kind"] == "run_started" and rows[-1]["kind"] == "run_finished"
    kinds = {r["kind"] for r in rows}
    assert {"graph_tasks", "graph_updates", "graph_checkpoints", "graph_messages",
            "middleware_enter", "middleware_exit", "model_call", "model_result",
            "tool_call", "tool_result"} <= kinds
    middleware = {r["payload"]["middleware"] for r in rows if r["kind"] == "middleware_enter"}
    assert {"FilesystemMiddleware", "TodoListMiddleware", "ObserveMiddleware"} <= middleware
    calls = [r for r in rows if r["kind"] == "tool_call"]
    assert {r["tool_call_id"] for r in calls} == {"parallel-0", "parallel-1"}
    for call in calls:
        assert any(p["relation"] == "same tool call" and rows[p["id"]-1]["kind"] == "model_result"
                   for p in call["parents"])
    scheduled = {r["payload"]["input"][0]["id"]: r for r in rows
                 if r["kind"] == "graph_tasks" and r["node"] == "tools" and "input" in r["payload"]}
    assert set(scheduled) == {"parallel-0", "parallel-1"}
    assert len({r["task_id"] for r in scheduled.values()}) == 2
    for row in rows:
        assert row["run_id"] == rid
        if row["node"] == "tools" or row["kind"] == "graph_tools":
            task = scheduled[row["tool_call_id"]]
            assert row["task_id"] == task["task_id"]
            if row["id"] != task["id"]:
                assert task["id"] in [p["id"] for p in row["parents"]]
            for parent in row["parents"]:
                source = rows[parent["id"] - 1]
                if parent["relation"] != "observed order" and source["tool_call_id"]:
                    assert source["tool_call_id"] == row["tool_call_id"]
    results = {r["tool_call_id"]: r["payload"]["result"]["content"]
               for r in rows if r["kind"] == "tool_result"}
    assert results == {"parallel-0": "12", "parallel-1": "30"}
    assert not any(e["type"] == "flow_warning" for e in run.events)


def test_parallel_scopes_can_reuse_call_ids_and_complete_out_of_order():
    flow = ExecutionFlow()
    for branch in ("left", "right"):
        flow.add("graph_tasks", {"name": "tools", "id": branch, "input": [{"id": "same"}]}, (branch,))
        flow.add("tool_call", {"tool_call": {"id": "same"}}, runtime={
            "langgraph_node": "tools", "langgraph_checkpoint_ns": f"{branch}|tools:{branch}"})
    for branch in ("right", "left"):
        row = flow.add("graph_tools", {"tool_call_id": "same", "event": "tool-finished"}, (branch,))
        assert row["task_id"] == branch
        assert {flow.rows[p["id"] - 1]["task_id"] for p in row["parents"]} == {branch}


def test_flow_api_pagination_and_sse(tmp_path, monkeypatch):
    import backend.api.app as app_module
    from fastapi.testclient import TestClient

    monkeypatch.setattr(app_module, "ROOT", tmp_path)
    with TestClient(app_module.create_app(), base_url="http://127.0.0.1:8000") as client:
        session = client.post("/api/sessions", json={"scenario": "calculator", "tools": ["local"]}).json()
        run = client.post("/api/runs", json={"session_id": session["session_id"],
                          "thread_id": "api-flow", "message": "Calculate"}).json()["run_id"]
        stream = client.get(f"/api/runs/{run}/events")
        assert stream.status_code == 200 and '"type": "flow"' in stream.text
        first = client.get(f"/api/runs/{run}/flow?limit=2").json()
        assert first["run_id"] == run
        assert all(row["run_id"] == run for row in first["events"])
        assert first["has_more"] and len(first["events"]) == 2
        second = client.get(f"/api/runs/{run}/flow?after={first['next_after']}&limit=2").json()
        assert second["events"][0]["id"] > first["next_after"]
        assert client.get(f"/api/runs/{run}/flow?limit=0").status_code == 400
