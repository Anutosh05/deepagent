import asyncio
import uuid
import time
import re
import json
from threading import RLock
from collections import deque
from contextlib import nullcontext
from dataclasses import dataclass, field
from pathlib import Path
from langchain_core.messages import BaseMessageChunk
from backend.config import TraceOptions
from backend.debugging.deep_trace import TraceLog, TraceScope, boundary_sink
from backend.debugging.inspectors import safe_json, graph_info
from backend.debugging.trace_context import describe_event
from backend.debugging.execution_flow import ExecutionFlow
from backend.middleware.observe import event_sink
from backend.middleware.deep_observe import runtime_context
from backend.agents.factory import build_agent
from backend.mcp.client import discover_tools
from backend.scenarios import required_mcp_tools


class MissingScenarioTools(ValueError):
    """A scripted experiment cannot run its required steps."""

FLOW_MAX_BYTES = 64 * 1024 * 1024
FLOW_MAX_EVENTS = 20000

def run_result(values):
    """Extract the root agent's answer without treating tool calls as final answers."""
    messages = values.get("messages", []) if isinstance(values, dict) else []
    answer = None
    tools = []
    for message in reversed(messages):
        kind = getattr(message, "type", None)
        content = getattr(message, "content", None)
        if kind == "human":
            break
        if kind == "tool":
            tools.append({"name": getattr(message, "name", None), "content": content})
        if kind == "ai" and not getattr(message, "tool_calls", None) and content and answer is None:
            answer = content
    return safe_json({"answer": answer, "structured": values.get("structured_response")
                      if isinstance(values, dict) else None, "tools": list(reversed(tools))})

@dataclass
class Run:
    id: str
    session_id: str
    thread_id: str
    events: deque = field(default_factory=lambda: deque(maxlen=2000))
    sequence: int = 0
    revision: int = 0
    status: str = "running"
    task: asyncio.Task | None = None
    trace: TraceLog | None = None
    result: dict | None = None
    message_streams: dict = field(default_factory=dict)
    flow: ExecutionFlow = field(default_factory=ExecutionFlow)
    flow_events: list = field(default_factory=list)
    lock: RLock = field(default_factory=RLock)
    flow_bytes: int = 0
    flow_dropped: int = 0
    flow_stopped: bool = False

    def record(self, event):
        with self.lock:
            kind = event.get("type", "")
            if kind == "flow_boundary":
                self.record_flow(event["kind"], event["data"], runtime=event.get("runtime_context"))
                return
            self._record(event)
            if kind in ("before_model", "after_model", "model_request", "tool_request", "tool_finished"):
                self.record_flow(kind, event, runtime=runtime_context())

    def record_flow(self, kind, data, namespace=(), runtime=None):
        with self.lock:
            if self.flow_stopped:
                self.flow_dropped += 1
                return None
            try:
                row = self.flow.add(kind, data, namespace, runtime)
                row["run_id"] = self.id
            except Exception:
                self._record({"type": "flow_warning", "message": "A runtime event could not be captured."})
                return None
            size = len(json.dumps(row, ensure_ascii=False).encode("utf-8"))
            if len(self.flow_events) >= FLOW_MAX_EVENTS or self.flow_bytes + size > FLOW_MAX_BYTES:
                self.flow.rows.pop()
                self.flow_stopped = True
                self.flow_dropped += 1
                self._record({"type": "flow_warning", "message": "Live graph capture reached its 20,000 event or 64 MB limit. Further events are omitted."})
                return None
            self.flow_bytes += size
            self.sequence += 1
            self.revision += 1
            event = {"seq": self.sequence, "revision": self.revision, "type": "flow", "data": row, "run_id": self.id}
            self.flow_events.append(event)
            return event

    def _record(self, event):
        self.sequence += 1
        self.revision += 1
        kind = event.get("type", "")
        context = None
        try:
            if kind in ("values", "updates", "message"):
                data = event.get("data")
                if kind == "message":
                    data = [data, event.get("metadata", {})]
                context = describe_event("graph_" + ("messages" if kind == "message" else kind),
                                         {"namespace": event.get("namespace", []), "data": data})
            elif kind in ("before_model", "after_model", "model_request", "tool_request", "tool_finished"):
                context = describe_event(kind, event)
        except Exception:
            context = None  # Attribution must never interrupt an agent run.
        self.events.append({"seq": self.sequence, "revision": self.revision, "run_id": self.id,
                            **self.flow.snapshot.redact_json(safe_json(event)),
                            **({"context": self.flow.snapshot.redact_json(safe_json(context))} if context else {})})

    def record_message(self, namespace, message, metadata):
        with self.lock:
            return self._record_message(namespace, message, metadata)

    def _record_message(self, namespace, message, metadata):
        """Keep one timeline row per streamed message, including parallel subgraphs."""
        scope = (tuple(namespace or ()), metadata.get("langgraph_node"),
                 metadata.get("langgraph_step"), metadata.get("langgraph_checkpoint_ns"),
                 getattr(message, "tool_call_id", None))
        role = getattr(message, "type", "")
        if role and role.endswith("MessageChunk"):
            role = role.removesuffix("MessageChunk").lower()
        message_id = getattr(message, "id", None)
        # LangChain can generate a fresh lc_<uuid> for each otherwise ID-less chunk.
        if isinstance(message, BaseMessageChunk) and isinstance(message_id, str) and re.fullmatch(
                r"lc_[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", message_id):
            message_id = None
        key = (*scope, message_id or "<no-id>", role)
        anonymous = (*scope, "<no-id>", role)
        if key not in self.message_streams and key != anonymous and anonymous in self.message_streams:
            self.message_streams[key] = self.message_streams.pop(anonymous)
        elif key == anonymous and key not in self.message_streams:
            matches = [k for k in self.message_streams if k[:len(scope)] == scope and k[-1] == role]
            if len(matches) == 1:
                key = matches[0]
        stream = self.message_streams.get(key)
        if stream is None:
            self.record({"type": "message", "namespace": namespace, "data": message,
                         "metadata": metadata, "complete": not isinstance(message, BaseMessageChunk)})
            self.message_streams[key] = {"message": message, "row": self.events[-1],
                                         "metadata": metadata, "namespace": namespace,
                                         "dirty": False, "last_publish": time.monotonic()}
            self.message_streams[key]["flow_row"] = self.record_flow(
                "graph_messages", [message, metadata], namespace, metadata)
            return
        previous = stream["message"]
        if isinstance(message, BaseMessageChunk) and isinstance(previous, BaseMessageChunk):
            try:
                stream["message"] = previous + message
            except (TypeError, ValueError):
                # Some providers emit incompatible metadata across chunks.
                left, right = previous.content, message.content
                content = left + right if type(left) is type(right) else [
                    *(left if isinstance(left, list) else [left]),
                    *(right if isinstance(right, list) else [right])]
                stream["message"] = message.model_copy(update={"content": content})
        else:
            # A full message may follow its chunks. It supersedes the accumulated text.
            stream["message"] = message
        stream["dirty"] = True
        if time.monotonic() - stream["last_publish"] >= 0.05:
            self.publish_message(stream)

    def publish_message(self, stream, complete=False):
        with self.lock:
            return self._publish_message(stream, complete)

    def _publish_message(self, stream, complete=False):
        row = stream["row"]
        message = stream["message"]
        event = {"type": "message", "namespace": stream["namespace"], "data": message,
                 "metadata": stream["metadata"], "complete": complete or not isinstance(message, BaseMessageChunk)}
        try:
            context = describe_event("graph_messages", {"namespace": event["namespace"],
                                      "data": [message, event["metadata"]]})
        except Exception:
            context = None
        self.revision += 1
        row.update({**self.flow.snapshot.redact_json(safe_json(event)), "revision": self.revision})
        if context:
            row["context"] = self.flow.snapshot.redact_json(safe_json(context))
        flow_row = stream.get("flow_row")
        if flow_row:
            revised = {**flow_row["data"],
                       "payload": self.flow.clean({"message": message, "metadata": stream["metadata"]}),
                       "complete": complete or not isinstance(message, BaseMessageChunk)}
            if context:
                revised["context"] = self.flow.clean(context)
            delta = len(json.dumps(revised, ensure_ascii=False).encode("utf-8")) - len(json.dumps(flow_row["data"], ensure_ascii=False).encode("utf-8"))
            if self.flow_bytes + delta <= FLOW_MAX_BYTES:
                self.revision += 1
                flow_row["revision"] = self.revision
                flow_row["data"].update(revised)
                self.flow_bytes += delta
            elif not self.flow_stopped:
                self.flow_stopped = True
                self.flow_dropped += 1
                self._record({"type": "flow_warning", "message": "Live graph capture reached its 64 MB limit. Further events are omitted."})
        stream["dirty"] = False
        stream["last_publish"] = time.monotonic()

    def finish_messages(self):
        for stream in self.message_streams.values():
            if stream["dirty"] or not stream["row"].get("complete"):
                self.publish_message(stream, complete=True)
        self.message_streams.clear()

class Lab:
    def __init__(self, checkpointer, store, history=None):
        self.checkpointer = checkpointer
        self.store = store
        self.history = history
        self.sessions = {}
        self.runs = {}
        self.active_threads = set()
        self.trace_dir = Path(__file__).resolve().parents[1] / "data" / "traces"

    async def configure(self, config):
        remote = []
        warnings = []
        if "mcp" in config.tools:
            try:
                remote = await asyncio.wait_for(discover_tools(retry="retry" in config.middleware), timeout=8)
            except Exception as exc:
                warnings.append("MCP unavailable. Start run_mcp_server.py and save settings again. " + type(exc).__name__)
        if config.mode == "scripted":
            missing = required_mcp_tools(config.scenario) - {tool.name for tool in remote}
            if missing:
                raise MissingScenarioTools(
                    f"Missing MCP tools ({', '.join(sorted(missing))}). "
                    "Enable MCP, start run_mcp_server.py on the host and rebuild the agent.")
        agent = build_agent(config, self.checkpointer, self.store, remote)
        sid = uuid.uuid4().hex
        self.sessions[sid] = (config, agent)
        return {"session_id": sid, "warnings": warnings, "graph": graph_info(agent)}

    def start(self, sid, thread, payload, trace_options=None):
        if sid not in self.sessions:
            raise KeyError("Unknown session")
        # Serialize runs for a checkpoint thread to avoid conflicting writes.
        if thread in self.active_threads:
            raise ValueError("This thread already has an active run")
        run = Run(uuid.uuid4().hex, sid, thread)
        options = trace_options or TraceOptions()
        config = self.sessions[sid][0]
        secret = config.api_key.get_secret_value() if config.api_key else ""
        run.flow = ExecutionFlow([secret])
        if options.enabled:
            try:
                run.trace = TraceLog(self.trace_dir / (run.id + ".jsonl"), options, [secret],
                                     {"run_id": run.id, "thread_id": thread, "options": options.model_dump()})
            except OSError as exc:
                run.record({"type": "trace_warning", "message": "Cannot create trace: " + type(exc).__name__})
        self.runs[run.id] = run
        self.active_threads.add(thread)
        run.task = asyncio.create_task(self.execute(run, payload))
        return run.id

    async def execute(self, run, payload):
        config, agent = self.sessions[run.session_id]
        token = event_sink.set(run.record)
        trace_token = boundary_sink.set(run.trace)
        run.record_flow("run_started", payload if isinstance(payload, dict) else
                        {"resume": getattr(payload, "resume", None)})
        cfg = {"configurable": {"thread_id": run.thread_id}, "recursion_limit": config.recursion_limit}
        interrupted = False
        root_values = {}
        error = None
        try:
            with TraceScope(run.trace) if run.trace else nullcontext():
                # Preserve native graph namespaces and stream modes.
                modes = ["updates", "values", "messages", "tasks", "checkpoints", "tools", "custom"]
                async for ns, mode, data in agent.astream(payload, config=cfg,
                        stream_mode=modes, subgraphs=True):
                    if not ns and mode == "values" and isinstance(data, dict):
                        root_values = data
                    if mode == "updates" and isinstance(data, dict) and "__interrupt__" in data:
                        interrupted = True
                    if run.trace:
                        run.trace.record("graph_" + mode, {"namespace": ns, "data": data})
                    if mode != "messages":
                        run.record_flow("graph_" + mode, data, ns)
                    if mode not in ("updates", "values", "messages"):
                        continue
                    if mode == "messages":
                        message, metadata = data
                        run.record_message(ns, message, metadata)
                    else:
                        run.record({"type": mode, "namespace": ns, "data": data})
            # The checkpoint is authoritative for structured responses and resumed runs.
            try:
                snapshot = await agent.aget_state(cfg)
                if isinstance(snapshot.values, dict) and snapshot.values:
                    root_values = snapshot.values
            except Exception:
                pass  # The root stream still supplies the latest available state.
            run.status = "interrupted" if interrupted else "finished"
        except asyncio.CancelledError:
            run.status = "cancelled"
        except Exception as exc:
            # Provider exception text can contain request details. Expose type only.
            run.status = "error"
            error = type(exc).__name__
            run.record({"type": "error", "error": type(exc).__name__})
        finally:
            run.finish_messages()
            boundary_sink.reset(trace_token)
            event_sink.reset(token)
            self.active_threads.discard(run.thread_id)
            if run.trace:
                run.trace.close()
                run.record({"type": "trace_status", "status": run.trace.status()})
            run.result = run.flow.snapshot.redact_json({"status": run.status, **run_result(root_values), "error": error})
            run.result["flow_capture"] = {"complete": not run.flow_stopped, "dropped": run.flow_dropped}
            if run.status != "finished":
                run.result["answer"] = None
                run.result["structured"] = None
            run.record_flow("run_finished", run.result)
            run.record({"type": "result", "data": run.result})
            if self.history:
                try:
                    await asyncio.to_thread(self.history.save, run, config)
                except Exception as exc:
                    run.record({"type": "history_warning", "message": "Could not save run history: " + type(exc).__name__})
            run.record({"type": "end", "status": run.status})
