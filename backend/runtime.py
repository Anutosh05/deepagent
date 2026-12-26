import asyncio
import uuid
from collections import deque
from contextlib import nullcontext
from dataclasses import dataclass, field
from pathlib import Path
from backend.config import TraceOptions
from backend.debugging.deep_trace import TraceLog, TraceScope, boundary_sink
from backend.debugging.inspectors import safe_json, graph_info
from backend.middleware.observe import event_sink
from backend.agents.factory import build_agent
from backend.mcp.client import discover_tools

@dataclass
class Run:
    id: str
    session_id: str
    thread_id: str
    events: deque = field(default_factory=lambda: deque(maxlen=2000))
    sequence: int = 0
    status: str = "running"
    task: asyncio.Task | None = None
    trace: TraceLog | None = None

    def record(self, event):
        self.sequence += 1
        self.events.append({"seq": self.sequence, **safe_json(event)})

class Lab:
    def __init__(self, checkpointer, store):
        self.checkpointer = checkpointer
        self.store = store
        self.sessions = {}
        self.runs = {}
        self.active_threads = set()
        self.trace_dir = Path(__file__).resolve().parents[1] / "data" / "traces"

    async def configure(self, config):
        remote = []
        warnings = []
        if "mcp" in config.tools:
            try:
                remote = await asyncio.wait_for(discover_tools(), timeout=8)
            except Exception as exc:
                warnings.append("MCP unavailable. Start run_mcp_server.py and save settings again. " + type(exc).__name__)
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
        if options.enabled:
            config = self.sessions[sid][0]
            secret = config.api_key.get_secret_value() if config.api_key else ""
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
        cfg = {"configurable": {"thread_id": run.thread_id}, "recursion_limit": config.recursion_limit}
        interrupted = False
        try:
            with TraceScope(run.trace) if run.trace else nullcontext():
                # Preserve native graph namespaces and stream modes.
                modes = ["updates", "values", "messages"]
                if run.trace:
                    modes += ["tasks", "checkpoints", "tools", "custom"]
                async for ns, mode, data in agent.astream(payload, config=cfg,
                        stream_mode=modes, subgraphs=True):
                    if mode == "updates" and isinstance(data, dict) and "__interrupt__" in data:
                        interrupted = True
                    if run.trace:
                        run.trace.record("graph_" + mode, {"namespace": ns, "data": data})
                    if mode not in ("updates", "values", "messages"):
                        continue
                    if mode == "messages":
                        message, metadata = data
                        run.record({"type": "message", "namespace": ns,
                                    "data": message, "metadata": metadata})
                    else:
                        run.record({"type": mode, "namespace": ns, "data": data})
            run.status = "interrupted" if interrupted else "finished"
        except asyncio.CancelledError:
            run.status = "cancelled"
        except Exception as exc:
            # Provider exception text can contain request details. Expose type only.
            run.status = "error"
            run.record({"type": "error", "error": type(exc).__name__})
        finally:
            boundary_sink.reset(trace_token)
            event_sink.reset(token)
            self.active_threads.discard(run.thread_id)
            if run.trace:
                run.trace.close()
                run.record({"type": "trace_status", "status": run.trace.status()})
            run.record({"type": "end", "status": run.status})
