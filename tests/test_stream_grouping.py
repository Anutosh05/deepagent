from langchain_core.messages import AIMessage, AIMessageChunk, ToolMessage
import json
import httpx
import pytest

from backend.runtime import Run
from backend.api.app import create_app
from types import SimpleNamespace


def test_chunks_update_one_timeline_event():
    run = Run("run", "session", "thread")
    meta = {"langgraph_node": "model", "langgraph_step": 2}
    run.record_message((), AIMessageChunk(content="Hello", id="m1"), meta)
    first_revision = run.revision
    run.record({"type": "updates", "data": {"other": {}}})
    run.record_message((), AIMessageChunk(content=" world", id="m1"), meta)
    run.finish_messages()
    messages = [e for e in run.events if e["type"] == "message"]
    assert len(messages) == 1
    assert messages[0]["seq"] == 1
    assert messages[0]["revision"] > first_revision
    assert messages[0]["data"]["content"] == "Hello world"
    assert messages[0]["context"]["messages"][0]["role"] == "assistant"
    assert messages[0]["complete"]


def test_parallel_and_anonymous_messages_do_not_merge():
    run = Run("run", "session", "thread")
    meta = {"langgraph_node": "model", "langgraph_step": 2}
    run.record_message(("a",), AIMessageChunk(content="A"), meta)
    run.record_message(("b",), AIMessageChunk(content="B", id="b"), meta)
    run.record_message(("a",), AIMessageChunk(content="1", id="a"), meta)
    run.record_message(("b",), AIMessageChunk(content="2", id="b"), meta)
    run.record_message(("a",), AIMessage(content="A1", id="a"), meta)
    run.finish_messages()
    assert [e["data"]["content"] for e in run.events] == ["A1", "B2"]
    assert all(e["complete"] for e in run.events)


def test_tool_messages_with_identical_stream_metadata_stay_separate():
    run = Run("run", "session", "thread")
    for call, value in (("first", "12"), ("second", "30")):
        run.record_message((), ToolMessage(content=value, tool_call_id=call), {"langgraph_node": "tools"})
    run.finish_messages()
    assert [(row["tool_call_id"], row["payload"]["message"]["content"]) for row in run.flow.rows] == [
        ("first", "12"), ("second", "30")]


def test_tool_call_chunks_are_merged():
    run = Run("run", "session", "thread")
    meta = {"langgraph_node": "model", "langgraph_step": 1}
    run.record_message((), AIMessageChunk(content="", id="m", tool_call_chunks=[
        {"name": "calculate", "args": '{"a":', "id": "call", "index": 0}]), meta)
    run.record_message((), AIMessageChunk(content="", id="m", tool_call_chunks=[
        {"name": None, "args": '12}', "id": None, "index": 0}]), meta)
    run.finish_messages()
    assert len(run.events) == 1
    assert run.events[0]["data"]["tool_calls"][0]["args"] == {"a": 12}


@pytest.mark.asyncio
async def test_replay_returns_updated_message_with_its_original_sequence():
    run = Run("run", "session", "thread")
    meta = {"langgraph_node": "model", "langgraph_step": 1}
    run.record_message((), AIMessageChunk(content="Hello", id="m"), meta)
    cursor = run.revision
    run.record({"type": "updates", "data": {}})
    run.record_message((), AIMessageChunk(content=" world", id="m"), meta)
    run.finish_messages()
    run.status = "finished"
    run.record({"type": "end", "status": "finished"})
    app = create_app()
    app.state.lab = SimpleNamespace(runs={"run": run})
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                 base_url="http://127.0.0.1:8000") as client:
        response = await client.get("/api/runs/run/events", headers={"Last-Event-ID": str(cursor)})
    rows = [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]
    messages = [row for row in rows if row["type"] == "message"]
    assert len(messages) == 1
    assert messages[0]["seq"] == 1
    assert messages[0]["data"]["content"] == "Hello world"
    assert rows[-1]["type"] == "end"
