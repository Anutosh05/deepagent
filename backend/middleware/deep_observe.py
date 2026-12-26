"""Capture model and tool boundaries even when Python line tracing is unavailable."""
from time import perf_counter
from uuid import uuid4
from langchain.agents.middleware import AgentMiddleware
from backend.debugging.deep_trace import boundary_sink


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
        if not sink:
            return handler(request)
        call_id, start = uuid4().hex, perf_counter()
        sink.record("model_call", {"call_id": call_id, **model_input(request)})
        try:
            result = handler(request)
            sink.record("model_result", {"call_id": call_id, "result": result})
            return result
        except Exception as exc:
            sink.record("model_error", {"call_id": call_id, "error": type(exc).__name__, "message": str(exc)})
            raise
        finally:
            sink.record("model_duration", {"call_id": call_id, "ms": (perf_counter()-start)*1000})

    async def awrap_model_call(self, request, handler):
        sink = boundary_sink.get()
        if not sink:
            return await handler(request)
        call_id, start = uuid4().hex, perf_counter()
        sink.record("model_call", {"call_id": call_id, **model_input(request)})
        try:
            result = await handler(request)
            sink.record("model_result", {"call_id": call_id, "result": result})
            return result
        except Exception as exc:
            sink.record("model_error", {"call_id": call_id, "error": type(exc).__name__, "message": str(exc)})
            raise
        finally:
            sink.record("model_duration", {"call_id": call_id, "ms": (perf_counter()-start)*1000})

    def wrap_tool_call(self, request, handler):
        sink = boundary_sink.get()
        if not sink:
            return handler(request)
        call_id, start = uuid4().hex, perf_counter()
        sink.record("tool_call", {"call_id": call_id, "tool_call": request.tool_call})
        try:
            result = handler(request)
            sink.record("tool_result", {"call_id": call_id, "result": result})
            return result
        except Exception as exc:
            sink.record("tool_error", {"call_id": call_id, "error": type(exc).__name__, "message": str(exc)})
            raise
        finally:
            sink.record("tool_duration", {"call_id": call_id, "ms": (perf_counter()-start)*1000})

    async def awrap_tool_call(self, request, handler):
        sink = boundary_sink.get()
        if not sink:
            return await handler(request)
        call_id, start = uuid4().hex, perf_counter()
        sink.record("tool_call", {"call_id": call_id, "tool_call": request.tool_call})
        try:
            result = await handler(request)
            sink.record("tool_result", {"call_id": call_id, "result": result})
            return result
        except Exception as exc:
            sink.record("tool_error", {"call_id": call_id, "error": type(exc).__name__, "message": str(exc)})
            raise
        finally:
            sink.record("tool_duration", {"call_id": call_id, "ms": (perf_counter()-start)*1000})
