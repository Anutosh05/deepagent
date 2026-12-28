"""Describe observed runtime boundaries using SDK data and explicit attribution."""
from collections.abc import Mapping


def attr(value, name, default=None):
    return value.get(name, default) if isinstance(value, Mapping) else getattr(value, name, default)


def message_view(message):
    role = attr(message, "type") or attr(message, "role", "unknown")
    if isinstance(role, str) and role.endswith("MessageChunk"):
        role = role.removesuffix("MessageChunk").lower()
    role = {"human": "user", "ai": "assistant"}.get(role, role)
    name = attr(message, "name")
    calls = attr(message, "tool_calls", []) or []
    return {"role": role, "name": name, "id": attr(message, "id"),
            "tool_call_id": attr(message, "tool_call_id"), "content": attr(message, "content"),
            "tool_calls": [{"name": attr(c, "name"), "id": attr(c, "id"), "args": attr(c, "args")}
                           for c in calls]}


def message_route(view, recipient):
    sender = view.get("name") or {"user": "User", "assistant": "Model", "system": "System",
                                  "tool": "Tool"}.get(view.get("role"), "Unknown")
    return {**view, "sender": sender, "recipient": recipient}


def describe_event(kind, data):
    """Use observed fields where available. Unknown senders remain unknown."""
    d = data if isinstance(data, dict) else {}
    ns = d.get("namespace") or []
    scope = " / ".join(map(str, ns)) or "Root agent"
    runtime = d.get("runtime_context") or {}
    if runtime.get("langgraph_checkpoint_ns"):
        scope = str(runtime["langgraph_checkpoint_ns"])
    ctx = {"scope": scope, "sender": "Unknown", "receiver": "Unknown",
           "trigger": "Not reported by the runtime", "summary": kind.replace("_", " ")}
    if kind == "model_call":
        messages = ([message_view(d["system_message"])] if d.get("system_message") else []) + [message_view(m) for m in d.get("messages") or []]
        model = d.get("model_type") or "Model"
        ctx.update(sender=runtime.get("langgraph_node") or scope, receiver=model,
                   trigger="Agent requested a model invocation", summary="Model request",
                   correlation_id=d.get("call_id"), messages=[message_route(m, model) for m in messages],
                   available_tools=[attr(t, "name") for t in d.get("tools") or []], settings=d.get("settings"))
    elif kind in ("model_result", "model_error", "model_duration"):
        result = d.get("result")
        messages = attr(result, "result") or attr(result, "messages", []) or []
        ctx.update(sender="Model", receiver="Agent", trigger="Model invocation " + kind.split("_")[1],
                   summary=kind.replace("_", " ").capitalize(), correlation_id=d.get("call_id"),
                   error=d.get("error"), error_message=d.get("message"), duration_ms=d.get("ms"),
                   messages=[message_route(message_view(m), runtime.get("langgraph_node") or "Agent") for m in messages]
                   if isinstance(messages, (list, tuple)) else [])
    elif kind in ("tool_call", "tool_result", "tool_duration", "tool_error"):
        call = d.get("tool_call") or {}
        name = attr(call, "name") or d.get("tool_name") or "Tool"
        result = d.get("result")
        ctx.update(sender="Agent" if kind == "tool_call" else name,
                   receiver=name if kind == "tool_call" else "Agent",
                   trigger="Assistant requested a tool" if kind == "tool_call" else "Tool invocation " + kind.split("_")[1],
                   summary=kind.replace("_", " ").capitalize(), correlation_id=d.get("call_id"),
                   tool_call_id=attr(call, "id") or attr(result, "tool_call_id"),
                   tool_name=name, arguments=attr(call, "args"), error=d.get("error"),
                   error_message=d.get("message"), duration_ms=d.get("ms"))
        if result is not None:
            ctx["messages"] = [message_route(message_view(result), "Agent")] if attr(result, "content") is not None else []
    elif kind.startswith("graph_"):
        raw = d.get("data")
        mode = kind.removeprefix("graph_")
        if mode == "messages" and isinstance(raw, (list, tuple)) and len(raw) == 2:
            msg, meta = raw
            meta = meta if isinstance(meta, dict) else {}
            view = message_view(msg)
            role = view["role"]
            sender = view["name"] or {"user": "User", "assistant": "Model", "tool": "Tool", "system": "System"}.get(role, role)
            ctx.update(sender=meta.get("langgraph_node") or sender, receiver="Graph stream",
                       trigger="Node emitted a message", summary=f"{role} message",
                       node=meta.get("langgraph_node"), step=meta.get("langgraph_step"),
                       triggers=meta.get("langgraph_triggers"), messages=[message_route(view, "Graph stream")])
        elif mode == "tasks" and isinstance(raw, dict):
            node = raw.get("name") or "Unknown node"
            done = "result" in raw or "error" in raw
            ctx.update(sender=node if done else "Graph scheduler", receiver="Graph state" if done else node,
                       trigger="Task completed" if done else "Scheduler dispatched task",
                       summary=f"{node} {'completed' if done else 'scheduled'}", node=node,
                       task_id=raw.get("id"), triggers=raw.get("triggers"), error=raw.get("error"))
        elif mode == "updates" and isinstance(raw, dict):
            nodes = list(raw)
            ctx.update(sender=", ".join(nodes), receiver="Graph state", trigger="Node returned a state update",
                       summary="State update", nodes=nodes)
            ctx["state_keys"] = sorted({key for state in raw.values() if isinstance(state, dict) for key in state})
            ctx["messages"] = [message_route(message_view(m), "Graph state") for state in raw.values() if isinstance(state, dict)
                               for m in state.get("messages", [])]
        elif mode == "tools" and isinstance(raw, dict):
            name = raw.get("tool_name") or "Tool"
            event = raw.get("event", "tool event")
            ctx.update(sender="Agent" if event == "tool-started" else name,
                       receiver=name if event == "tool-started" else "Graph state",
                       trigger=event, summary=event.replace("-", " ").capitalize(),
                       tool_name=name, tool_call_id=raw.get("tool_call_id"), arguments=raw.get("input"))
            if raw.get("output") is not None:
                ctx["messages"] = [message_view(raw["output"])]
        elif mode == "values" and isinstance(raw, dict):
            ctx.update(sender="Graph runtime", receiver="State stream", trigger="Graph emitted a state snapshot",
                       summary="State snapshot", state_keys=list(raw),
                       messages=[message_route(message_view(m), "State snapshot") for m in raw.get("messages", [])[-5:]])
        elif mode == "checkpoints" and isinstance(raw, dict):
            config = (raw.get("config") or {}).get("configurable", {})
            metadata = raw.get("metadata") or {}
            ctx.update(sender="Graph runtime", receiver="Checkpointer", trigger="Graph emitted a checkpoint",
                       summary="Checkpoint saved", checkpoint_id=config.get("checkpoint_id"),
                       step=metadata.get("step"), next_nodes=raw.get("next"),
                       state_keys=list((raw.get("values") or {}).keys()))
        else:
            ctx.update(sender="Graph runtime", receiver="Trace recorder", trigger=f"Graph emitted {mode}",
                       summary=f"Graph {mode}")
    elif kind == "python_frame":
        function = d.get("function") or "Python frame"
        parent = d.get("parent_function") or "Python runtime"
        ctx.update(sender=parent if d.get("event") == "call" else function,
                   receiver=function if d.get("event") == "call" else parent if d.get("event") == "return" else "Frame locals",
                   trigger="Python " + str(d.get("event", "frame")), summary="Python frame " + str(d.get("event", "")),
                   frame_id=d.get("frame_id"), parent_frame=d.get("parent_frame"), file=d.get("file"), line=d.get("line"),
                   previous_line=d.get("previous_line"), module=d.get("module"))
    elif kind in ("before_model", "after_model", "model_request", "tool_request", "tool_finished"):
        descriptions = {
            "before_model": ("Graph runtime", "Observe middleware", "Before-model hook invoked"),
            "after_model": ("Graph runtime", "Observe middleware", "After-model hook invoked"),
            "model_request": ("Observe middleware", "Model handler", "Model request wrapped by middleware"),
            "tool_request": ("Agent", d.get("name") or "Tool", "Tool request wrapped by middleware"),
            "tool_finished": (d.get("name") or "Tool", "Agent", "Tool handler returned or raised"),
        }
        sender, receiver, trigger = descriptions[kind]
        ctx.update(sender=sender, receiver=receiver, trigger=trigger, summary=kind.replace("_", " ").capitalize(),
                   tool_call_id=d.get("tool_call_id"), arguments=d.get("arguments"), tool_name=d.get("name"))
    if runtime:
        ctx["runtime"] = runtime
        ctx["node"] = runtime.get("langgraph_node")
        ctx["step"] = runtime.get("langgraph_step")
        ctx["triggers"] = runtime.get("langgraph_triggers")
    return ctx
