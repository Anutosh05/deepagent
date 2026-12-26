"""Standalone advanced SDK experiments. Run with python -m backend.debugging.advanced NAME."""
import argparse
import asyncio
from pydantic import BaseModel
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.store.memory import InMemoryStore
from backend.agents.factory import build_agent
from backend.config import SessionConfig
from backend.debugging.catalog import inventory
from backend.models import create_model

class OrderReport(BaseModel):
    order_id: str
    status: str
    explanation: str

async def run(name):
    if name == "inventory":
        print(inventory())
        return
    if name == "structured":
        # Provider support determines whether structured output uses a tool or native schema.
        import getpass
        config = SessionConfig(mode="gemini", api_key=getpass.getpass("Gemini key: "))
        model = create_model(config).with_structured_output(OrderReport)
        print(await model.ainvoke("Return an example report for ORD-100, status processing."))
        return
    from deepagents.backends import CompositeBackend, StateBackend, StoreBackend
    from deepagents import create_deep_agent
    if name == "routing":
        # Observe how paths under /memories/ are routed to the store.
        backend = CompositeBackend(default=StateBackend(),
            routes={"/memories/": StoreBackend(namespace=lambda rt: ("lab-routing",))})
        config = SessionConfig(scenario="files", tools=[])
        agent = create_deep_agent(model=create_model(config), backend=backend,
                                  store=InMemoryStore(), checkpointer=InMemorySaver())
    elif name == "compiled":
        # A compiled graph can be exposed as a subagent. Inspect the pinned SDK's schema.
        from langgraph.graph import StateGraph, START, END, MessagesState
        graph = StateGraph(MessagesState)
        def review(state):
            from langchain_core.messages import AIMessage
            return {"messages": [AIMessage(content="Review completed by compiled graph.")]}
        graph.add_node("review", review)
        graph.add_edge(START, "review")
        graph.add_edge("review", END)
        compiled = graph.compile()
        agent = create_deep_agent(model=create_model(SessionConfig(scenario="compiled")),
            subagents=[{"name": "reviewer", "description": "Review a report", "runnable": compiled}],
            checkpointer=InMemorySaver())
    else:
        config = SessionConfig(scenario="calculator", tools=["local"])
        agent = build_agent(config, InMemorySaver(), InMemoryStore())
    async for event in agent.astream({"messages": [{"role": "user", "content": "Calculate the sample task."}]},
                config={"configurable": {"thread_id": "advanced"}}, stream_mode="updates", subgraphs=True):
        print(event)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("name", choices=["inventory", "structured", "routing", "compiled", "stream"])
    asyncio.run(run(parser.parse_args().name))
