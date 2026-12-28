from pathlib import Path
import shutil
import inspect
from deepagents import create_deep_agent
from deepagents.backends import FilesystemBackend, CompositeBackend, StateBackend, StoreBackend
from backend.models import create_model
from backend.tools.local import local_tools
from backend.middleware.observe import ObserveMiddleware
from backend.middleware.deep_observe import DeepObserveMiddleware
from backend.middleware.flow_hooks import create_observed_deep_agent

ROOT = Path(__file__).resolve().parents[2]

def build_agent(config, checkpointer=None, store=None, remote_tools=()):
    """Construction only. Invoke the returned graph to begin execution."""
    model = create_model(config)
    tools = local_tools() if "local" in config.tools else []
    if "mcp" in config.tools:
        tools.extend(remote_tools)
    middleware = []
    # Recent Deep Agents versions leave todo planning to explicit middleware.
    from langchain.agents.middleware import TodoListMiddleware
    middleware.append(TodoListMiddleware())
    if "observe" in config.middleware:
        middleware.append(ObserveMiddleware())
    if "retry" in config.middleware:
        from langchain.agents.middleware import ToolRetryMiddleware
        middleware.append(ToolRetryMiddleware(max_retries=2))
    if "summarize" in config.middleware:
        # A deliberately low threshold makes compaction observable in a small lab.
        from langchain.agents.middleware import SummarizationMiddleware
        middleware.append(SummarizationMiddleware(model=model, trigger=("messages", 6), keep=("messages", 3)))
    if "filter" in config.middleware:
        from langchain.agents.middleware import AgentMiddleware
        class ReadOnlyTools(AgentMiddleware):
            def wrap_model_call(self, request, handler):
                return handler(request.override(tools=[t for t in request.tools if t.name != "create_ticket"]))
            async def awrap_model_call(self, request, handler):
                return await handler(request.override(tools=[t for t in request.tools if t.name != "create_ticket"]))
        middleware.append(ReadOnlyTools())
    middleware.append(DeepObserveMiddleware())
    kwargs = dict(model=model, tools=tools, system_prompt=config.system_prompt,
                  middleware=middleware, checkpointer=checkpointer)
    if store is not None:
        kwargs["store"] = store
    routes = {}
    if config.backend == "store":
        # Shared across lab threads in this process; the in-memory store resets on restart.
        routes["/memories/"] = StoreBackend(namespace=lambda runtime: ("lab-memories",))
    if config.memory or config.skills:
        root = ROOT / "data" / "reference"
        if not root.exists():
            shutil.copytree(ROOT / "resources", root)
        routes["/reference/"] = FilesystemBackend(root_dir=str(root), virtual_mode=True)
        if config.memory:
            kwargs["memory"] = ["/reference/AGENTS.md"]
        if config.skills:
            kwargs["skills"] = ["/reference/skills/"]
    if routes:
        kwargs["backend"] = CompositeBackend(default=StateBackend(), routes=routes)
    if config.structured:
        from pydantic import BaseModel
        from langchain.agents.structured_output import ToolStrategy
        class OrderReport(BaseModel):
            order_id: str
            status: str
            explanation: str
        kwargs["response_format"] = ToolStrategy(OrderReport)
    if config.subagents:
        # The researcher has its own task. Replaying the parent's script here
        # would delegate again or attempt the parent's approval-protected write.
        researcher = create_model(config.model_copy(update={"scenario": "order"})) if config.mode == "scripted" else model
        kwargs["subagents"] = [{"name": "researcher", "description": "Investigate sample orders and knowledge.",
            "system_prompt": "Research the requested order using available tools.",
            "tools": [t for t in tools if t.name != "create_ticket"], "model": researcher,
            "middleware": [DeepObserveMiddleware()]}]
    if config.compiled:
        from langgraph.graph import StateGraph, MessagesState, START, END
        from langchain_core.messages import AIMessage
        graph = StateGraph(MessagesState)
        def review(state):
            # Breakpoint: this node runs inside the delegated compiled graph.
            return {"messages": [AIMessage(content="Compiled review completed.")]}
        graph.add_node("review", review)
        graph.add_edge(START, "review")
        graph.add_edge("review", END)
        kwargs.setdefault("subagents", []).append({"name": "reviewer",
            "description": "Review a sample report with a compiled graph.", "runnable": graph.compile()})
    if config.approvals:
        kwargs["interrupt_on"] = {"create_ticket": True}
    # Breakpoint here and step into the installed SDK.
    supported = inspect.signature(create_deep_agent).parameters
    for name in kwargs:
        if name not in supported:
            raise RuntimeError(f"Installed deepagents does not support {name}; check the SDK version.")
    return create_observed_deep_agent(create_deep_agent, **kwargs)
