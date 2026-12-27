import csv
import io
import json

import httpx
import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore

from backend.api.app import create_app
from backend.config import SessionConfig, TraceOptions
from backend.runtime import Lab


@pytest.mark.asyncio
async def test_trace_attribution_and_filtered_exports(tmp_path):
    lab = Lab(InMemorySaver(), InMemoryStore())
    lab.trace_dir = tmp_path
    session = await lab.configure(SessionConfig(scenario="calculator", tools=["local"]))
    assert session["graph"]["node_details"]["tools"]["implementation"] == "ToolNode"
    rid = lab.start(session["session_id"], "context-test",
                    {"messages": [{"role": "user", "content": "Calculate 12 times 8"}]},
                    TraceOptions(enabled=True, python_lines=False))
    run = lab.runs[rid]
    await run.task
    assert run.status == "finished"
    calls = run.trace.page(kind="model_call")["events"]
    assert any(m["sender"] == "User" and m["recipient"] == "ScriptedChatModel"
               for m in calls[0]["context"]["messages"])
    tool = run.trace.page(kind="tool_call")["events"][0]["context"]
    result = run.trace.page(kind="tool_result")["events"][0]["context"]
    assert tool["tool_call_id"] == result["tool_call_id"]
    assert tool["arguments"] == {"a": 12, "b": 8}
    assert result["messages"][0]["content"] == "96"
    assert tool["node"] == "tools"
    assert run.trace.page(kind="graph_tasks")["events"][0]["context"]["node"]
    app = create_app()
    app.state.lab = lab
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                 base_url="http://127.0.0.1:8000") as client:
        for fmt in ("jsonl", "json", "csv"):
            response = await client.get(f"/api/traces/{rid}/download", params={"format": fmt, "kind": "tool_call"})
            assert response.status_code == 200
            if fmt == "json":
                rows = response.json()
            elif fmt == "jsonl":
                rows = [json.loads(line) for line in response.text.splitlines()]
            else:
                rows = list(csv.DictReader(io.StringIO(response.text)))
            assert len(rows) == 1 and rows[0]["kind"] == "tool_call"
        page = await client.get(f"/api/traces/{rid}", params={"category": "python"})
        assert page.json()["events"] == []
        assert (await client.get(f"/api/traces/{rid}/download", params={"format": "invalid"})).status_code == 422
