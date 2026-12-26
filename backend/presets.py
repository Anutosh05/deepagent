"""Runnable configurations for the dashboard and CLI."""
from backend.config import SessionConfig

PRESETS = {
    "basic": {},
    "full": {"tools": ["local", "mcp"], "subagents": True, "approvals": True, "memory": True, "skills": True,
             "backend": "store", "middleware": ["observe", "retry"]},
    "calculator": {},
    "parallel": {},
    "planning": {},
    "files": {},
    "large": {"middleware": ["observe", "summarize"]},
    "order": {"tools": ["local", "mcp"]},
    "knowledge": {"tools": ["mcp"]},
    "delegation": {"tools": ["mcp"], "subagents": True},
    "approval": {"tools": ["mcp"], "approvals": True},
    "retry": {"tools": ["mcp"], "middleware": ["observe", "retry"]},
    "filter": {"tools": ["mcp"], "middleware": ["observe", "filter"]},
    "memory": {"memory": True},
    "skills": {"skills": True},
    "store": {"backend": "store"},
    "structured": {"structured": True},
    "compiled": {"compiled": True},
    "routing": {"backend": "store"},
}

def preset(name):
    if name not in PRESETS:
        raise ValueError("Unknown preset")
    options = {"tools": ["local"], **PRESETS[name]}
    return SessionConfig(scenario=name, **options)
