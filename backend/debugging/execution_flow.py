"""Build a live graph of observed runtime transfers and correlated boundaries."""
from threading import RLock
from time import monotonic

from backend.config import TraceOptions
from backend.debugging.deep_trace import Snapshot
from backend.debugging.inspectors import safe_json
from backend.debugging.trace_context import attr, describe_event


class ExecutionFlow:
    def __init__(self, secrets=()):
        self.snapshot = Snapshot(TraceOptions(max_depth=12, max_items=1000, max_string=1000000), secrets)
        self.started = monotonic()
        self.rows = []
        self.lock = RLock()
        self.last = {}
        self.calls = {}
        self.tools = {}
        self.tasks = {}
        self.tool_tasks = {}
        self.task_tools = {}
        self.active_tasks = {}

    def clean(self, value):
        try:
            return self.snapshot.value(safe_json(value))
        except Exception:
            return {"$unavailable": type(value).__name__}

    def add(self, kind, data, namespace=(), runtime=None):
        with self.lock:
            runtime = runtime or {}
            ns = tuple(namespace or ())
            node = runtime.get("langgraph_node")
            step = runtime.get("langgraph_step")
            # A middleware callback carries its task path in checkpoint_ns.
            # The stream supplies the enclosing graph namespace separately.
            path = str(runtime.get("langgraph_checkpoint_ns") or "").split("|")
            if not ns and len(path) > 1:
                ns = tuple(path[:-1])
            scope = runtime.get("langgraph_checkpoint_ns") or " / ".join(ns) or "Root agent"
            category = "runtime"
            source, target, trigger = "Graph runtime", "Graph state", kind
            context = {}
            try:
                if kind.startswith("graph_"):
                    context = describe_event(kind, {"namespace": ns, "data": data})
                elif kind in ("run_started", "run_finished"):
                    context = {"sender": "User" if kind == "run_started" else "Graph runtime",
                               "receiver": "Graph runtime" if kind == "run_started" else "User",
                               "trigger": "Run submitted" if kind == "run_started" else "Run ended"}
                elif kind.startswith("middleware_"):
                    owner = data.get("middleware", "Middleware")
                    hook = data.get("hook", "hook")
                    entering = kind == "middleware_enter"
                    context = {"sender": (node or "Agent runtime") if entering else owner,
                               "receiver": owner if entering else (node or "Agent runtime"),
                               "trigger": f"{hook} {'entered' if entering else 'returned' if kind == 'middleware_exit' else 'failed'}",
                               "node": node, "step": step}
                else:
                    context = describe_event(kind, {**data, "runtime_context": runtime})
                source = context.get("sender") or source
                target = context.get("receiver") or target
                trigger = context.get("trigger") or trigger
                node = node or context.get("node")
                step = step if step is not None else context.get("step")
            except Exception:
                pass
            if kind.startswith("model_"):
                category = "model"
            elif kind in ("run_started", "run_finished"):
                category = "graph"
            elif kind.startswith("tool_") or kind == "graph_tools":
                category = "tools"
            elif kind.startswith("middleware_") or kind in ("before_model", "after_model") or "Middleware" in str(node):
                category = "middleware"
            elif kind in ("graph_updates", "graph_values"):
                category = "state"
            elif kind == "graph_messages":
                category = "messages"
            elif kind == "graph_checkpoints":
                category = "memory"
            elif kind == "graph_tasks":
                category = "middleware" if "Middleware" in str(data.get("name", "")) else "graph"
            if kind == "graph_messages" and isinstance(data, (list, tuple)) and len(data) == 2:
                data = {"message": data[0], "metadata": data[1]}
            if not isinstance(data, dict):
                data = {"value": data}
            if kind == "graph_updates" and len(context.get("nodes", [])) == 1:
                node = context["nodes"][0]
            call_id = data.get("call_id")
            tool = data.get("tool_call") or attr(data.get("input"), "tool_call")
            tool_id = attr(tool, "id") or data.get("tool_call_id") or context.get("tool_call_id")
            if kind in ("graph_messages", "graph_updates"):
                ids = {m["tool_call_id"] for m in context.get("messages", []) if m.get("tool_call_id")}
                if len(ids) == 1:
                    tool_id = ids.pop()
            is_task = kind == "graph_tasks"
            task_id = data.get("id") if is_task else None
            if is_task and node == "tools":
                inputs = data.get("input")
                if isinstance(inputs, list) and len(inputs) == 1:
                    tool_id = attr(inputs[0], "id")
            if not is_task:
                task_node, _, token = path[-1].rpartition(":")
                if token and task_node == node:
                    task_id = token
                elif tool_id:
                    task_id = self.tool_tasks.get((ns, tool_id))
                elif node:
                    # A node name alone cannot identify parallel invocations.
                    active = self.active_tasks.get((ns, node), set())
                    if len(active) == 1:
                        task_id = next(iter(active))
            if task_id:
                tool_id = tool_id or self.task_tools.get((ns, task_id))
            parents = []
            def link(parent, relation):
                if parent and all(p["id"] != parent for p in parents):
                    parents.append({"id": parent, "relation": relation})
            if call_id:
                link(self.calls.get(call_id), "same invocation")
            if data.get("parent_call_id"):
                link(self.calls.get(data["parent_call_id"]), "enclosing middleware")
            if tool_id:
                link(self.tools.get((ns, tool_id)), "same tool call")
            if task_id:
                link(self.tasks.get((ns, task_id)), "same graph task" if is_task else "node execution")
            if not parents:
                link(self.last.get(ns), "observed order")
            fid = len(self.rows) + 1
            row = {"id": fid, "kind": kind, "category": category, "source": source, "target": target,
                   "trigger": trigger, "namespace": list(ns), "scope": scope, "node": node, "step": step,
                   "call_id": call_id, "tool_call_id": tool_id, "task_id": task_id,
                   "ms": round((monotonic() - self.started) * 1000, 2),
                   "parents": parents, "context": self.clean(context), "payload": self.clean(data)}
            row = self.snapshot.redact_json(safe_json(row))
            self.rows.append(row)
            self.last[ns] = fid
            if call_id and kind in ("model_call", "tool_call", "middleware_enter"):
                self.calls[call_id] = fid
            if tool_id and kind == "tool_call":
                self.tools[(ns, tool_id)] = fid
            if task_id and is_task:
                active = self.active_tasks.setdefault((ns, node), set())
                if "result" in data or "error" in data:
                    active.discard(task_id)
                else:
                    active.add(task_id)
                    self.tasks[(ns, task_id)] = fid
                    if tool_id:
                        self.tool_tasks[(ns, tool_id)] = task_id
                        self.task_tools[(ns, task_id)] = tool_id
            # A model response can request several tools. Link each request to its producer.
            def remember_calls(value):
                if isinstance(value, dict):
                    for key, item in value.items():
                        if key == "tool_calls" and isinstance(item, list):
                            for call in item:
                                if isinstance(call, dict) and call.get("id"):
                                    self.tools[(ns, call["id"])] = fid
                        else:
                            remember_calls(item)
                elif isinstance(value, list):
                    for item in value:
                        remember_calls(item)
            if kind in ("model_result", "graph_messages"):
                remember_calls(row["payload"])
            return row
