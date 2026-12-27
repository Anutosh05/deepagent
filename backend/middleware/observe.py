from contextvars import ContextVar
from time import perf_counter
from langchain.agents.middleware import AgentMiddleware

event_sink = ContextVar("event_sink", default=None)
active_boundary = ContextVar("active_boundary", default=None)

def emit(kind, **data):
    sink = event_sink.get()
    if sink:
        sink({"type": kind, **data, "parent_call_id": active_boundary.get()})

class ObserveMiddleware(AgentMiddleware):
    """Hooks surround model and tool calls. They need not be graph nodes."""
    def before_model(self, state, runtime):
        emit("before_model", message_count=len(state.get("messages", [])))

    async def abefore_model(self, state, runtime):
        return self.before_model(state, runtime)

    def after_model(self, state, runtime):
        emit("after_model", message_count=len(state.get("messages", [])))

    async def aafter_model(self, state, runtime):
        return self.after_model(state, runtime)

    def wrap_model_call(self, request, handler):
        emit("model_request", tools=[t.name for t in request.tools])
        return handler(request)

    async def awrap_model_call(self, request, handler):
        emit("model_request", tools=[t.name for t in request.tools])
        return await handler(request)

    def wrap_tool_call(self, request, handler):
        start = perf_counter()
        call = request.tool_call
        emit("tool_request", name=call.get("name"), tool_call_id=call.get("id"), arguments=call.get("args"))
        status = "error"
        try:
            result = handler(request)
            status = "returned"
            return result
        finally:
            emit("tool_finished", name=call.get("name"), tool_call_id=call.get("id"), status=status,
                 duration_ms=round((perf_counter()-start)*1000, 2))

    async def awrap_tool_call(self, request, handler):
        start = perf_counter()
        call = request.tool_call
        emit("tool_request", name=call.get("name"), tool_call_id=call.get("id"), arguments=call.get("args"))
        status = "error"
        try:
            result = await handler(request)
            status = "returned"
            return result
        finally:
            emit("tool_finished", name=call.get("name"), tool_call_id=call.get("id"), status=status,
                 duration_ms=round((perf_counter()-start)*1000, 2))
