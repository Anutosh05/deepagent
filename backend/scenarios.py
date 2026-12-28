"""Reproducible tool sequences for the scripted model. Tool names are checked at runtime."""
SCENARIOS = {
    "basic": [],
    "memory": [],
    "skills": [("read_file", {"file_path": "/reference/skills/order-review/SKILL.md"})],
    "full": [("write_todos", {"todos": [{"content": "Review order", "status": "in_progress"}]}),
             ("get_order", {"order_id": "ORD-100"}),
             ("write_file", {"file_path": "/report.txt", "content": "Order reviewed"}),
             ("task", {"description": "Review order ORD-100", "subagent_type": "researcher"}),
             ("create_ticket", {"subject": "Review order", "request_id": "lab-full-001"})],
    "filter": [("get_order", {"order_id": "ORD-100"})],
    "compiled": [("task", {"description": "Review sample report", "subagent_type": "reviewer"})],
    "store": [("write_file", {"file_path": "/memories/note.txt", "content": "Shared note"}),
              ("read_file", {"file_path": "/memories/note.txt"})],
    "routing": [("write_file", {"file_path": "/memories/note.txt", "content": "Shared note"})],
    "parallel": [("calculate", {"a": 3, "b": 4}), ("calculate", {"a": 5, "b": 6})],
    "large": [("large_result", {"lines": 300})],
    "calculator": [("calculate", {"a": 12, "b": 8})],
    "order": [("get_order", {"order_id": "ORD-100"})],
    "planning": [("write_todos", {"todos": [{"content": "Review order", "status": "in_progress"}]})],
    "files": [("write_file", {"file_path": "/notes.txt", "content": "Sample notes"}),
              ("read_file", {"file_path": "/notes.txt"})],
    "delegation": [("task", {"description": "Review order ORD-100", "subagent_type": "researcher"})],
    "approval": [("create_ticket", {"subject": "Review order", "request_id": "lab-ticket-001"})],
    "retry": [("fail_once", {"key": "lab-retry"})],
    "knowledge": [("search_documents", {"query": "shipping"})],
}

def required_mcp_tools(scenario):
    required = {name for name, _ in SCENARIOS.get(scenario, ())
                if name in {"get_order", "search_documents", "create_ticket", "fail_once"}}
    if scenario == "delegation":
        required.add("get_order")
    return required

def catalog():
    return [{"id": key, "steps": [name for name, _ in steps]} for key, steps in SCENARIOS.items()]
