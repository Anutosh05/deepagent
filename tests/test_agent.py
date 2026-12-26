import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore
from backend.config import SessionConfig
from backend.agents.factory import build_agent
from backend.debugging.inspectors import graph_info

@pytest.mark.asyncio
async def test_calculator_loop():
    # Inspect messages after each graph step in this deterministic run.
    agent = build_agent(SessionConfig(scenario="calculator", tools=["local"]), InMemorySaver(), InMemoryStore())
    result = await agent.ainvoke({"messages": [{"role": "user", "content": "Calculate"}]},
                                config={"configurable": {"thread_id": "test-calculator"}})
    assert any(m.type == "tool" and "96" in str(m.content) for m in result["messages"])

def test_graph_inspection():
    agent = build_agent(SessionConfig(tools=["local"]), InMemorySaver(), InMemoryStore())
    graph = graph_info(agent)
    assert graph["nodes"] and graph["edges"]
