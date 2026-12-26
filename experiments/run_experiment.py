"""Run a preset in the PyCharm debugger. Start MCP first for MCP scenarios."""
import argparse
import asyncio
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore
from backend.agents.factory import build_agent
from backend.mcp.client import discover_tools
from backend.presets import PRESETS, preset

async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("scenario", choices=PRESETS, nargs="?", default="calculator")
    args = parser.parse_args()
    config = preset(args.scenario)
    remote = await discover_tools() if "mcp" in config.tools else []
    agent = build_agent(config, InMemorySaver(), InMemoryStore(), remote)
    print(agent.get_graph().draw_mermaid())
    # Step into astream to inspect graph updates and middleware.
    async for event in agent.astream({"messages": [{"role": "user", "content": "Run the lab scenario."}]},
            config={"configurable": {"thread_id": "experiment"}}, stream_mode="updates", subgraphs=True):
        print(event)

if __name__ == "__main__":
    asyncio.run(main())
