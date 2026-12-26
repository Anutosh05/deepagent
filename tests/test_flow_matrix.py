import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore
from backend.agents.factory import build_agent
from backend.config import SessionConfig

@pytest.mark.asyncio
@pytest.mark.parametrize("scenario,expected_count", [("parallel", 2), ("files", 2), ("planning", 1), ("large", 1)])
async def test_scripted_tool_results(scenario, expected_count):
    agent = build_agent(SessionConfig(scenario=scenario, tools=["local"]), InMemorySaver(), InMemoryStore())
    result = await agent.ainvoke({"messages": [{"role": "user", "content": "Run the scenario"}]},
                                config={"configurable": {"thread_id": scenario}})
    tools = [m for m in result["messages"] if m.type == "tool"]
    assert len(tools) == expected_count

@pytest.mark.asyncio
async def test_structured_response():
    agent = build_agent(SessionConfig(scenario="structured", structured=True, tools=[]),
                        InMemorySaver(), InMemoryStore())
    result = await agent.ainvoke({"messages": [{"role": "user", "content": "Review order"}]},
                                config={"configurable": {"thread_id": "structured"}})
    assert result["structured_response"].order_id == "ORD-100"

@pytest.mark.asyncio
async def test_stream_updates():
    agent = build_agent(SessionConfig(scenario="calculator", tools=["local"]), InMemorySaver(), InMemoryStore())
    events = [e async for e in agent.astream({"messages": [{"role": "user", "content": "Calculate"}]},
              config={"configurable": {"thread_id": "stream"}}, stream_mode="updates")]
    assert events
