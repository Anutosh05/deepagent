import pytest
import aiosqlite
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.store.memory import InMemoryStore
from backend.config import SessionConfig
from backend.agents.factory import build_agent

@pytest.mark.asyncio
async def test_checkpoint_survives_reopen(tmp_path):
    path = str(tmp_path / "checkpoint.sqlite")
    cfg = {"configurable": {"thread_id": "persist"}}
    async with aiosqlite.connect(path) as db:
        saver = AsyncSqliteSaver(db)
        await saver.setup()
        agent = build_agent(SessionConfig(tools=["local"], scenario="calculator"), saver, InMemoryStore())
        await agent.ainvoke({"messages": [{"role": "user", "content": "Calculate"}]}, config=cfg)
    async with aiosqlite.connect(path) as db:
        saver = AsyncSqliteSaver(db)
        saved = await saver.aget_tuple(cfg)
        assert saved is not None
        # Delta channels can be reconstructed from earlier checkpoints.
        restored = build_agent(SessionConfig(tools=["local"], scenario="calculator"), saver, InMemoryStore())
        state = await restored.aget_state(cfg)
        assert state.values["messages"]
