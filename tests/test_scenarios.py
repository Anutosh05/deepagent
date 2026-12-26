import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore
from backend.config import SessionConfig
from backend.agents.factory import build_agent

@pytest.mark.asyncio
@pytest.mark.parametrize("scenario,expected", [("planning", "write_todos"), ("files", "write_file")])
async def test_builtin_tool_flow(scenario, expected):
    agent = build_agent(SessionConfig(scenario=scenario, tools=[]), InMemorySaver(), InMemoryStore())
    result = await agent.ainvoke({"messages": [{"role": "user", "content": "Run scenario"}]},
                                config={"configurable": {"thread_id": scenario}})
    calls = [call["name"] for m in result["messages"] for call in getattr(m, "tool_calls", [])]
    assert expected in calls
