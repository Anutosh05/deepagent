import inspect
import json
from datetime import datetime, date
from pathlib import Path

def safe_json(value):
    """Convert SDK messages and graph events into browser-safe JSON."""
    def default(obj):
        if hasattr(obj, "model_dump"):
            return obj.model_dump(mode="json")
        if isinstance(obj, (datetime, date, Path)):
            return str(obj)
        if isinstance(obj, (set, tuple)):
            return list(obj)
        return str(obj)
    return json.loads(json.dumps(value, default=default))

def node_details(node):
    implementation = node.data
    target = getattr(implementation, "func", None) or getattr(implementation, "afunc", None)
    if target is None and implementation is not None:
        target = type(implementation)
    details = {"implementation": type(implementation).__name__ if implementation else "Boundary",
               "name": getattr(implementation, "name", None)}
    if target is not None:
        try:
            details["file"] = inspect.getsourcefile(target)
            details["line"] = inspect.getsourcelines(target)[1]
        except (OSError, TypeError):
            pass
    return details


def graph_info(agent):
    graph = agent.get_graph()
    return {"mermaid": graph.draw_mermaid(),
            "nodes": list(graph.nodes),
            "node_details": {key: node_details(node) for key, node in graph.nodes.items()},
            "edges": [{"source": e.source, "target": e.target, "conditional": e.conditional}
                      for e in graph.edges]}

def source_map():
    from deepagents import create_deep_agent
    from langchain.agents import create_agent
    from langgraph.graph import StateGraph
    entries = []
    for obj in [create_deep_agent, create_agent, StateGraph]:
        try:
            entries.append({"name": obj.__name__, "file": inspect.getsourcefile(obj),
                            "line": inspect.getsourcelines(obj)[1]})
        except (OSError, TypeError):
            pass
    return entries
