import pytest
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore
from langgraph.types import Command
from backend.config import SessionConfig
from backend.agents.factory import build_agent
from langchain_core.tools import tool

@tool
def create_ticket(subject: str, request_id: str) -> str:
    """Create a test ticket."""
    return "created " + request_id

@pytest.mark.asyncio
async def test_reject_protected_tool():
    config = SessionConfig(scenario="approval", tools=["mcp"], approvals=True)
    agent = build_agent(config, InMemorySaver(), InMemoryStore(), [create_ticket])
    cfg = {"configurable": {"thread_id": "approval-test"}}
    first = await agent.ainvoke({"messages": [{"role": "user", "content": "Start"}]}, config=cfg)
    assert "__interrupt__" in first
    result = await agent.ainvoke(Command(resume={"decisions": [{"type": "reject", "message": "Test rejection"}]}), config=cfg)
    assert not any("created lab-ticket" in str(m.content) for m in result["messages"] if m.type == "tool")
