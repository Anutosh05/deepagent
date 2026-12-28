"""Observe configured middleware hooks without changing their return values."""
import inspect
from functools import wraps
from types import FunctionType
from uuid import uuid4

from langchain.agents.middleware import AgentMiddleware
from backend.middleware.observe import active_boundary, event_sink
from backend.middleware.deep_observe import DeepObserveMiddleware, runtime_context

HOOKS = ("before_agent", "after_agent", "before_model", "after_model",
         "wrap_model_call", "wrap_tool_call")


def hook_input(value):
    if hasattr(value, "tool_call"):
        return {"tool_call": value.tool_call}
    if hasattr(value, "messages"):
        return {"messages": value.messages, "system_message": getattr(value, "system_message", None),
                "tools": [getattr(t, "name", None) for t in getattr(value, "tools", []) or []]}
    return value


def instrument_middleware(instance):
    """Override only hooks implemented by this middleware, preserving SDK signatures."""
    cls = type(instance)
    if getattr(cls, "_execution_flow_instrumented", False):
        return instance
    overrides = {}
    for base_name in HOOKS:
        for name in (base_name, "a" + base_name):
            original = getattr(cls, name, None)
            if original is None or original is getattr(AgentMiddleware, name, None):
                continue

            def decorate(fn, hook):
                def enter(value, owner):
                    sink = event_sink.get()
                    if not sink:
                        return None
                    call = uuid4().hex
                    parent = active_boundary.get()
                    try:
                        sink({"type": "flow_boundary", "kind": "middleware_enter",
                              "runtime_context": runtime_context(),
                              "data": {"call_id": call, "parent_call_id": parent,
                                       "middleware": type(owner).__name__, "hook": hook,
                                       "input": hook_input(value)}})
                    except Exception:
                        return None
                    return call

                def leave(call, owner, result=None, error=None):
                    sink = event_sink.get()
                    if call and sink:
                        if hasattr(result, "result"):
                            result = {"messages": result.result,
                                      "structured_response": getattr(result, "structured_response", None)}
                        try:
                            sink({"type": "flow_boundary", "kind": "middleware_error" if error else "middleware_exit",
                                  "runtime_context": runtime_context(),
                                  "data": {"call_id": call, "middleware": type(owner).__name__, "hook": hook,
                                           "output": result, "error": error}})
                        except Exception:
                            pass

                if inspect.iscoroutinefunction(fn):
                    @wraps(fn)
                    async def wrapped(owner, *args, **kwargs):
                        call = enter(args[0] if args else kwargs.get("request", kwargs.get("state")), owner)
                        token = active_boundary.set(call) if call else None
                        try:
                            result = await fn(owner, *args, **kwargs)
                            leave(call, owner, result)
                            return result
                        except Exception as exc:
                            leave(call, owner, error=type(exc).__name__)
                            raise
                        finally:
                            if token is not None:
                                active_boundary.reset(token)
                else:
                    @wraps(fn)
                    def wrapped(owner, *args, **kwargs):
                        call = enter(args[0] if args else kwargs.get("request", kwargs.get("state")), owner)
                        token = active_boundary.set(call) if call else None
                        try:
                            result = fn(owner, *args, **kwargs)
                            leave(call, owner, result)
                            return result
                        except Exception as exc:
                            leave(call, owner, error=type(exc).__name__)
                            raise
                        finally:
                            if token is not None:
                                active_boundary.reset(token)
                return wrapped

            overrides[name] = decorate(original, name)
    if not overrides:
        return instance
    # Middleware names are used by the SDK when constructing graph nodes.
    observed_cls = type(cls.__name__, (cls,), {**overrides, "__slots__": (), "_execution_flow_instrumented": True})
    instance.__class__ = observed_cls
    return instance


def create_observed_deep_agent(factory, **kwargs):
    """Observe the final SDK middleware stack at its agent-construction boundary.

    The isolated globals keep the SDK module unchanged. The SDK currently calls
    create_agent from create_deep_agent after assembling its default middleware.
    """
    if not inspect.isfunction(factory) or "create_agent" not in factory.__globals__:
        kwargs["middleware"] = [instrument_middleware(m) for m in kwargs.get("middleware", [])]
        return factory(**kwargs)
    original_create = factory.__globals__["create_agent"]

    def observed_create(*args, **options):
        # Capture the final prompt after skill and memory injection, and tool
        # execution only after approval. Preserve the SDK's other hook ordering.
        stack = sorted(options.get("middleware", []), key=lambda m: isinstance(m, DeepObserveMiddleware))
        options["middleware"] = [instrument_middleware(m) for m in stack]
        return original_create(*args, **options)

    isolated = FunctionType(factory.__code__, {**factory.__globals__, "create_agent": observed_create},
                            factory.__name__, factory.__defaults__, factory.__closure__)
    isolated.__kwdefaults__ = factory.__kwdefaults__
    return isolated(**kwargs)
