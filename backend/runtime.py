import asyncio
import uuid
from collections import deque
from dataclasses import dataclass, field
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

    def start(self, sid, thread, payload):
        if sid not in self.sessions:
            raise KeyError("Unknown session")
        # Serialize runs for a checkpoint thread to avoid conflicting writes.
        if thread in self.active_threads:
            raise ValueError("This thread already has an active run")
        run = Run(uuid.uuid4().hex, sid, thread)
        self.runs[run.id] = run
        self.active_threads.add(thread)
        run.task = asyncio.create_task(self.execute(run, payload))
        return run.id

    async def execute(self, run, payload):
        config, agent = self.sessions[run.session_id]
        token = event_sink.set(run.record)
        cfg = {"configurable": {"thread_id": run.thread_id}, "recursion_limit": config.recursion_limit}
        try:
            # Native graph events retain their namespace and mode for inspection.
            async for ns, mode, data in agent.astream(payload, config=cfg,
                    stream_mode=["updates", "values", "messages"], subgraphs=True):
                if mode == "messages":
                    message, metadata = data
                    run.record({"type": "message", "namespace": ns,
                                "data": message, "metadata": metadata})
                else:
                    run.record({"type": mode, "namespace": ns, "data": data})
            run.status = "interrupted" if any(e.get("type") == "updates" and "__interrupt__" in str(e.get("data", {})) for e in run.events) else "finished"
        except asyncio.CancelledError:
            run.status = "cancelled"
        except Exception as exc:
            # Provider exception text can contain request details. Expose type only.
            run.status = "error"
            run.record({"type": "error", "error": type(exc).__name__})
        finally:
            event_sink.reset(token)
            self.active_threads.discard(run.thread_id)
            run.record({"type": "end", "status": run.status})
