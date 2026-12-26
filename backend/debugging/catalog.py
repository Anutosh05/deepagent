"""Inspect the installed SDK, including optional middleware that is not active by default."""
import importlib
import inspect
import pkgutil
from importlib.metadata import version, PackageNotFoundError

def inventory():
    from deepagents import create_deep_agent
    import deepagents.middleware as deep_middleware
    import langchain.agents.middleware as lc_middleware
    result = []
    for module in (deep_middleware, lc_middleware):
        for name, obj in inspect.getmembers(module, inspect.isclass):
            if not name.endswith("Middleware"):
                continue
            try:
                source = inspect.getsourcefile(obj)
                line = inspect.getsourcelines(obj)[1]
            except (OSError, TypeError):
                source, line = None, None
            result.append({"name": name, "module": obj.__module__, "file": source, "line": line})
    versions = {}
    for package in ("deepagents", "langchain", "langgraph", "langchain-google-genai",
                    "langchain-mcp-adapters", "mcp"):
        try:
            versions[package] = version(package)
        except PackageNotFoundError:
            versions[package] = None
    return {"versions": versions, "factory_signature": str(inspect.signature(create_deep_agent)),
            "middleware_classes": result,
            "note": "Available classes are not necessarily enabled in a particular graph."}
