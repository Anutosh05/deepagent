import json

import httpx
import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore

from backend.api.app import create_app
from backend.config import SessionConfig
from backend.runtime import Lab


@pytest.mark.asyncio
@pytest.mark.parametrize("scenario,structured", [("basic", False), ("calculator", False), ("structured", True)])
async def test_result_is_available_in_stream_and_api(scenario, structured):
    lab = Lab(InMemorySaver(), InMemoryStore())
    session = await lab.configure(SessionConfig(scenario=scenario, tools=["local"], structured=structured))
    rid = lab.start(session["session_id"], "output-" + scenario,
                    {"messages": [{"role": "user", "content": "Calculate 12 times 8"}]})
    run = lab.runs[rid]
    await run.task
    assert run.status == "finished"
    assert run.events[-2]["type"] == "result"
    assert run.events[-1]["type"] == "end"
    app = create_app()
    app.state.lab = lab
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                 base_url="http://127.0.0.1:8000") as client:
        response = await client.get(f"/api/runs/{rid}/result")
        assert response.status_code == 200
        result = response.json()
        assert result == run.events[-2]["data"]
        if structured:
            assert result["structured"]["order_id"] == "ORD-100"
        else:
            assert result["answer"]
        if scenario == "calculator":
            assert "96" in result["answer"]
            assert "96" in json.dumps(result["tools"])
        stream = await client.get(f"/api/runs/{rid}/events")
        assert '"type": "result"' in stream.text
