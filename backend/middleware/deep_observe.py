"""Capture model and tool boundaries even when Python line tracing is unavailable."""
from time import perf_counter
from uuid import uuid4
from langchain.agents.middleware import AgentMiddleware
from backend.debugging.deep_trace import boundary_sink
from backend.middleware.observe import event_sink, active_boundary


def runtime_context():
    try:
        from langgraph.config import get_config
        metadata = get_config().get("metadata", {})
        return {key: metadata.get(key) for key in
                ("thread_id", "langgraph_node", "langgraph_step", "langgraph_triggers", "langgraph_checkpoint_ns")
                if metadata.get(key) is not None}
    except RuntimeError:
        return {}


def record(sink, kind, data):
    context = runtime_context()
    if sink:
        sink.record(kind, {**data, "runtime_context": context})
    live = event_sink.get()
    if live:
        live_data = dict(data)
        if kind == "model_result" and hasattr(live_data.get("result"), "result"):
            response = live_data["result"]
            live_data["result"] = {"messages": response.result,
                                   "structured_response": getattr(response, "structured_response", None)}
        live_data["parent_call_id"] = active_boundary.get()
        live({"type": "flow_boundary", "kind": kind, "data": live_data, "runtime_context": context})


def observing():
    return boundary_sink.get() is not None or event_sink.get() is not None


def model_input(request):
    tools = []
    for tool in getattr(request, "tools", []) or []:
        schema = getattr(tool, "args_schema", None)
        try:
            schema = schema.model_json_schema() if hasattr(schema, "model_json_schema") else schema
        except Exception:
            schema = {"unavailable": True}
        tools.append({"name": getattr(tool, "name", None), "description": getattr(tool, "description", None),
                      "schema": schema})
    model = getattr(request, "model", None)
    return {"model_type": type(model).__name__, "messages": getattr(request, "messages", None),
            "system_message": getattr(request, "system_message", None), "tools": tools,
            "settings": getattr(request, "model_settings", None)}


class DeepObserveMiddleware(AgentMiddleware):
    def wrap_model_call(self, request, handler):
        sink = boundary_sink.get()
        if not observing():
            return handler(request)
        call_id, start = uuid4().hex, perf_counter()
        record(sink, "model_call", {"call_id": call_id, **model_input(request)})
        try:
            result = handler(request)
            record(sink, "model_result", {"call_id": call_id, "result": result})
            return result
        except Exception as exc:
            record(sink, "model_error", {"call_id": call_id, "error": type(exc).__name__, "message": str(exc)})
            raise
        finally:
            record(sink, "model_duration", {"call_id": call_id, "ms": (perf_counter()-start)*1000})

    async def awrap_model_call(self, request, handler):
        sink = boundary_sink.get()
        if not observing():
            return await handler(request)
        call_id, start = uuid4().hex, perf_counter()
        record(sink, "model_call", {"call_id": call_id, **model_input(request)})
        try:
            result = await handler(request)
            record(sink, "model_result", {"call_id": call_id, "result": result})
            return result
        except Exception as exc:
            record(sink, "model_error", {"call_id": call_id, "error": type(exc).__name__, "message": str(exc)})
            raise
        finally:
            record(sink, "model_duration", {"call_id": call_id, "ms": (perf_counter()-start)*1000})

    def wrap_tool_call(self, request, handler):
        sink = boundary_sink.get()
        if not observing():
            return handler(request)
        call_id, start = uuid4().hex, perf_counter()
        record(sink, "tool_call", {"call_id": call_id, "tool_call": request.tool_call})
        try:
            result = handler(request)
            record(sink, "tool_result", {"call_id": call_id, "tool_call": request.tool_call, "result": result})
            return result
        except Exception as exc:
            record(sink, "tool_error", {"call_id": call_id, "tool_call": request.tool_call, "error": type(exc).__name__, "message": str(exc)})
            raise
        finally:
            record(sink, "tool_duration", {"call_id": call_id, "tool_call": request.tool_call, "ms": (perf_counter()-start)*1000})

    async def awrap_tool_call(self, request, handler):
        sink = boundary_sink.get()
        if not observing():
            return await handler(request)
        call_id, start = uuid4().hex, perf_counter()
        record(sink, "tool_call", {"call_id": call_id, "tool_call": request.tool_call})
        try:
            result = await handler(request)
            record(sink, "tool_result", {"call_id": call_id, "tool_call": request.tool_call, "result": result})
            return result
        except Exception as exc:
            record(sink, "tool_error", {"call_id": call_id, "tool_call": request.tool_call, "error": type(exc).__name__, "message": str(exc)})
            raise
        finally:
            record(sink, "tool_duration", {"call_id": call_id, "tool_call": request.tool_call, "ms": (perf_counter()-start)*1000})
