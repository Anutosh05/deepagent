import asyncio
import csv
import io
import json
import re
from typing import Literal
from contextlib import asynccontextmanager
from pathlib import Path
import aiosqlite
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from fastapi.responses import StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.store.memory import InMemoryStore
from langgraph.types import Command
from backend.config import SessionConfig, RunRequest, ResumeRequest, AgentProfileWrite
from backend.agent_profiles import AgentProfileStore, ProfileNotFound, ProfileNameConflict
from backend.model_profiles import ModelProfileStore
from backend.run_history import RunHistory
from backend.runtime import Lab, MissingScenarioTools
from backend.debugging.inspectors import safe_json, source_map
from backend.debugging.deep_trace import TraceArchive
from backend.mcp.client import discover_tools
from backend.server_config import trusted_host, same_origin

ROOT = Path(__file__).resolve().parents[2]

def create_app(profile_path=None):
    @asynccontextmanager
    async def lifespan(app):
        (ROOT / "data").mkdir(exist_ok=True)
        app.state.profiles = AgentProfileStore(profile_path or ROOT / "data" / "agent_profiles.sqlite")
        app.state.models = ModelProfileStore(Path(profile_path).with_name("model_profiles.sqlite") if profile_path else ROOT / "data" / "model_profiles.sqlite")
        if not app.state.models.list():
            app.state.models.save(AgentProfileWrite(name="Scripted local", description="Local test model", config=SessionConfig()))
        app.state.run_history = RunHistory(Path(profile_path).with_name("run_history.sqlite") if profile_path else ROOT / "data" / "run_history.sqlite")
        async with aiosqlite.connect(str(ROOT / "data" / "checkpoints.sqlite")) as db:
            saver = AsyncSqliteSaver(db)
            await saver.setup()
            app.state.lab = Lab(saver, InMemoryStore(), app.state.run_history)
            yield
            tasks = [r.task for r in app.state.lab.runs.values() if r.task and not r.task.done()]
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

    app = FastAPI(lifespan=lifespan)
    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        # Validation errors can contain the submitted API key.
        return JSONResponse(status_code=422, content={"detail": [
            {"loc": list(e["loc"]), "type": e["type"]} for e in exc.errors()]})

    @app.middleware("http")
    async def local_origin(request: Request, call_next):
        # Restrict browser access to same-origin requests on trusted IP addresses.
        origin = request.headers.get("origin")
        host = request.headers.get("host", "")
        if not trusted_host(host):
            return JSONResponse(status_code=403, content={"detail": "Host denied"})
        if origin and not same_origin(origin, host):
            return JSONResponse(status_code=403, content={"detail": "Origin denied"})
        return await call_next(request)

    @app.get("/api/inventory")
    async def inventory():
        from backend.debugging.catalog import inventory as inspect_inventory
        return inspect_inventory()

    @app.get("/api/presets")
    async def presets():
        from backend.presets import PRESETS, preset
        return {name: preset(name).model_dump() for name in PRESETS}

    @app.get("/api/scenarios")
    async def scenarios():
        from backend.scenarios import catalog
        return catalog()

    @app.get("/api/mcp/protocol")
    async def mcp_protocol():
        from backend.mcp.client import inspect_protocol
        try:
            return await asyncio.wait_for(inspect_protocol(), 10)
        except Exception as exc:
            raise HTTPException(503, type(exc).__name__) from exc

    @app.post("/api/mcp/invoke")
    async def mcp_invoke(req: dict):
        from backend.mcp.manual import invoke_tool
        try:
            return safe_json(await asyncio.wait_for(
                invoke_tool(str(req.get("name", "")), req.get("arguments", {})), 10))
        except Exception as exc:
            raise HTTPException(400, type(exc).__name__) from exc

    @app.post("/api/sessions")
    async def configure(config: SessionConfig):
        try:
            if config.model_profile_id:
                config = app.state.models.resolve(config)
            return await app.state.lab.configure(config)
        except ProfileNotFound as exc:
            raise HTTPException(404, "Selected model profile no longer exists") from exc
        except MissingScenarioTools as exc:
            raise HTTPException(400, str(exc)) from exc
        except ValueError as exc:
            # Provider validation messages here contain no submitted credentials.
            raise HTTPException(400, detail="Invalid model configuration. Check endpoint, deployment and API version.") from exc
        except Exception as exc:
            raise HTTPException(400, detail="Configuration failed: " + type(exc).__name__) from exc

    def profile_operation(operation, *args):
        try:
            return operation(*args)
        except ProfileNotFound as exc:
            raise HTTPException(404, "Agent profile not found") from exc
        except ProfileNameConflict as exc:
            raise HTTPException(409, "An agent profile with this name already exists") from exc
        except (ValueError, OSError) as exc:
            raise HTTPException(400, "Could not protect model credentials on this host") from exc

    @app.get("/api/agent-profiles")
    def list_profiles():
        return profile_operation(app.state.profiles.list)

    @app.get("/api/model-profiles")
    def list_model_profiles():
        return profile_operation(app.state.models.list)

    @app.post("/api/model-profiles", status_code=201)
    def create_model_profile(profile: AgentProfileWrite):
        return profile_operation(app.state.models.save, profile)

    @app.put("/api/model-profiles/{profile_id}")
    def update_model_profile(profile_id: str, profile: AgentProfileWrite):
        return profile_operation(app.state.models.save, profile, profile_id)

    @app.delete("/api/model-profiles/{profile_id}")
    def delete_model_profile(profile_id: str):
        if any(p["config"].get("model_profile_id") == profile_id for p in app.state.profiles.list()):
            raise HTTPException(409, "This model is used by a saved agent. Select another model first.")
        profile_operation(app.state.models.delete, profile_id)
        return {"ok": True}

    class ModelTest(BaseModel):
        config: SessionConfig
        prompt: str = Field(min_length=1, max_length=20000)
        profile_id: str = ""

    @app.post("/api/model-profiles/test")
    async def test_model(request: ModelTest):
        from backend.models import create_model
        import time
        started = time.monotonic()
        try:
            config = request.config
            if request.profile_id and not config.api_key:
                saved = app.state.models.resolve(SessionConfig(model_profile_id=request.profile_id))
                if (config.mode != saved.mode or config.azure_auth != saved.azure_auth or
                        config.azure_endpoint != saved.azure_endpoint):
                    raise ValueError("Enter a key for the changed provider or endpoint")
                config = config.model_copy(update={"api_key": saved.api_key})
            model = create_model(config)
            response = await asyncio.wait_for(model.ainvoke(request.prompt), timeout=60)
            from backend.debugging.deep_trace import Snapshot
            from backend.config import TraceOptions
            key = config.api_key.get_secret_value() if config.api_key else ""
            return Snapshot(TraceOptions(), [key]).redact_json(
                {"content": safe_json(response.content), "usage": safe_json(getattr(response, "usage_metadata", None)),
                 "duration_ms": round((time.monotonic() - started) * 1000)})
        except Exception as exc:
            raise HTTPException(400, "Model test failed: " + type(exc).__name__) from exc

    @app.get("/api/agent-profiles/{profile_id}")
    def get_profile(profile_id: str):
        return profile_operation(app.state.profiles.get, profile_id)

    @app.post("/api/agent-profiles", status_code=201)
    def create_profile(profile: AgentProfileWrite):
        return profile_operation(app.state.profiles.save, profile)

    @app.put("/api/agent-profiles/{profile_id}")
    def update_profile(profile_id: str, profile: AgentProfileWrite):
        return profile_operation(app.state.profiles.save, profile, profile_id)

    @app.delete("/api/agent-profiles/{profile_id}")
    def delete_profile(profile_id: str):
        profile_operation(app.state.profiles.delete, profile_id)
        return {"ok": True}

    @app.delete("/api/sessions/{sid}")
    async def clear(sid: str):
        lab = app.state.lab
        if any(r.session_id == sid and r.status == "running" for r in lab.runs.values()):
            raise HTTPException(409, "Cancel active runs first")
        lab.sessions.pop(sid, None)
        return {"ok": True}

    @app.post("/api/runs")
    async def run(req: RunRequest):
        try:
            rid = app.state.lab.start(req.session_id, req.thread_id,
                                      {"messages": [{"role": "user", "content": req.message}]}, req.trace)
            return {"run_id": rid}
        except (KeyError, ValueError) as exc:
            raise HTTPException(400, str(exc)) from exc

    @app.post("/api/resume")
    async def resume(req: ResumeRequest):
        try:
            return {"run_id": app.state.lab.start(req.session_id, req.thread_id,
                                                   Command(resume={"decisions": req.decisions}), req.trace)}
        except (KeyError, ValueError) as exc:
            raise HTTPException(400, str(exc)) from exc

    @app.get("/api/runs/{rid}/events")
    async def events(rid: str, request: Request, after: int = 0):
        run = app.state.lab.runs.get(rid)
        if not run:
            raise HTTPException(404, "Run not found")
        async def generate():
            try:
                cursor = max(after, int(request.headers.get("last-event-id", "0")))
            except ValueError:
                cursor = after
            while True:
                # A streamed message retains its sequence number as its revision changes.
                with run.lock:
                    pending = sorted({e["revision"]: dict(e) for e in
                                      (*run.events, *run.flow_events) if e["revision"] > cursor}.values(),
                                     key=lambda e: e["revision"])
                    end_revision = next((e["revision"] for e in reversed(run.events)
                                         if e.get("type") == "end"), None)
                for event in pending:
                    cursor = event["revision"]
                    yield "id: " + str(cursor) + "\ndata: " + json.dumps(event) + "\n\n"
                if end_revision is not None and cursor >= end_revision:
                    break
                await asyncio.sleep(0.15)
        return StreamingResponse(generate(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache"})

    @app.get("/api/runs/{rid}/flow")
    async def execution_flow(rid: str, after: int = 0, limit: int = 200):
        run = app.state.lab.runs.get(rid)
        if after < 0 or not 1 <= limit <= 500:
            raise HTTPException(400, "Invalid flow page")
        if not run:
            archived = await asyncio.to_thread(app.state.run_history.get, rid)
            if not archived:
                raise HTTPException(404, "Run not found")
            page = await asyncio.to_thread(app.state.run_history.page, rid, after, limit)
            return {**page, "status": archived["status"], "run_id": rid}
        with run.lock:
            # Flow IDs are contiguous and start at one.
            rows = run.flow_events[after:after + limit + 1]
            page = [e["data"] for e in rows[:limit]]
            return {"run_id": rid, "events": page, "next_after": page[-1]["id"] if page else after,
                    "has_more": len(rows) > limit, "status": run.status}

    @app.get("/api/runs/{rid}/result")
    async def result(rid: str):
        run = app.state.lab.runs.get(rid)
        if not run:
            archived = await asyncio.to_thread(app.state.run_history.get, rid)
            if not archived:
                raise HTTPException(404, "Run not found")
            return archived["result"]
        return run.result or {"status": run.status, "answer": None, "structured": None, "tools": [], "error": None}

    @app.get("/api/run-history")
    async def run_history():
        return await asyncio.to_thread(app.state.run_history.list)

    @app.get("/api/run-history/{rid}")
    async def run_history_detail(rid: str):
        row = await asyncio.to_thread(app.state.run_history.get, rid)
        if row is None:
            raise HTTPException(404, "Run not found")
        return row

    @app.get("/api/run-history/{rid}/download")
    async def download_run_history(rid: str):
        if not re.fullmatch(r"[0-9a-f]{32}", rid):
            raise HTTPException(404, "Run not found")
        row = await asyncio.to_thread(app.state.run_history.get, rid)
        if row is None:
            raise HTTPException(404, "Run not found")
        async def export():
            yield '{"version":1,"run":' + json.dumps(row) + ',"events":['
            cursor, first = 0, True
            while True:
                page = await asyncio.to_thread(app.state.run_history.page, rid, cursor, 200)
                for event in page["events"]:
                    yield ("" if first else ",") + json.dumps(event)
                    first = False
                cursor = page["next_after"]
                if not page["has_more"]:
                    break
            yield "]}"
        return StreamingResponse(export(), media_type="application/json",
                                 headers={"Content-Disposition": f'attachment; filename="run-{rid}.json"'})

    @app.delete("/api/run-history/{rid}")
    async def delete_run_history(rid: str):
        active = app.state.lab.runs.get(rid)
        if active and active.status == "running":
            raise HTTPException(409, "Cannot delete an active run")
        if not await asyncio.to_thread(app.state.run_history.delete, rid):
            raise HTTPException(404, "Run not found")
        return {"ok": True}

    @app.post("/api/runs/{rid}/cancel")
    async def cancel(rid: str):
        run = app.state.lab.runs.get(rid)
        if not run:
            raise HTTPException(404, "Run not found")
        if run.task and not run.task.done():
            run.task.cancel()
        return {"ok": True}

    def get_trace(rid):
        if not re.fullmatch(r"[0-9a-f]{32}", rid):
            raise HTTPException(404, "Trace not found")
        lab = app.state.lab
        run = lab.runs.get(rid)
        if run and run.trace:
            return run.trace
        path = lab.trace_dir / (rid + ".jsonl")
        if not path.exists() or not path.with_suffix(".json").exists():
            raise HTTPException(404, "Trace not found")
        if not hasattr(lab, "trace_archives"):
            lab.trace_archives = {}
        if rid not in lab.trace_archives:
            try:
                archive = TraceArchive(path)
            except (OSError, ValueError):
                raise HTTPException(500, "Trace archive could not be read")
            if len(lab.trace_archives) >= 4:
                lab.trace_archives.pop(next(iter(lab.trace_archives)))
            lab.trace_archives[rid] = archive
        return lab.trace_archives[rid]

    @app.get("/api/traces")
    async def traces():
        lab = app.state.lab
        rows = {r.id: r.trace.status() for r in reversed(list(lab.runs.values())) if r.trace}
        if lab.trace_dir.exists():
            for path in sorted(lab.trace_dir.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)[:100]:
                try:
                    manifest = json.loads(path.read_text(encoding="utf-8"))
                    rows.setdefault(manifest["run_id"], manifest)
                except (OSError, ValueError, KeyError):
                    continue
        return list(rows.values())[:100]

    @app.get("/api/traces/{rid}")
    async def trace_page(rid: str, after: int = 0, limit: int = 100, kind: str = "", query: str = "",
                         category: Literal["", "boundary", "python"] = ""):
        if after < 0 or not 1 <= limit <= 500 or len(query) > 200 or len(kind) > 80:
            raise HTTPException(400, "Invalid trace page")
        return await asyncio.to_thread(get_trace(rid).page, after, limit, kind, query, category)

    @app.get("/api/traces/{rid}/download")
    async def trace_download(rid: str, format: Literal["jsonl", "json", "csv"] = "jsonl", kind: str = "",
                             query: str = "", category: Literal["", "boundary", "python"] = ""):
        trace = get_trace(rid)
        if not trace.status()["closed"]:
            raise HTTPException(409, "Wait for the run to finish before downloading")
        if len(query) > 200 or len(kind) > 80:
            raise HTTPException(400, "Invalid trace filter")
        if format == "jsonl" and not (kind or query or category):
            return FileResponse(trace.path, media_type="application/x-ndjson", filename=rid + ".jsonl")

        def export():
            cursor = 0
            first = True
            if format == "json":
                yield "["
            if format == "csv":
                yield "seq,ms,kind,category,context,data\r\n"
            while True:
                page = trace.page(cursor, 250, kind, query, category)
                for row in page["events"]:
                    if format == "csv":
                        buffer = io.StringIO(newline="")
                        csv.writer(buffer).writerow([row["seq"], row["ms"], row["kind"], row["category"],
                            json.dumps(row.get("context", {})), json.dumps(row["data"])])
                        yield buffer.getvalue()
                    else:
                        yield (("," if not first else "") if format == "json" else "") + json.dumps(row) + ("\n" if format == "jsonl" else "")
                    first = False
                cursor = page["next_after"]
                if not page["has_more"]:
                    break
            if format == "json":
                yield "]"

        media = {"jsonl": "application/x-ndjson", "json": "application/json", "csv": "text/csv"}[format]
        return StreamingResponse(export(), media_type=media,
                                 headers={"Content-Disposition": f'attachment; filename="{rid}.{format}"'})

    @app.get("/api/threads/{thread}/history")
    async def history(thread: str):
        cfg = {"configurable": {"thread_id": thread}}
        return safe_json([s async for s in app.state.lab.checkpointer.alist(cfg, limit=30)])

    @app.get("/api/sources")
    async def sources():
        return source_map()

    @app.get("/api/mcp/tools")
    async def mcp_tools():
        try:
            tools = await discover_tools()
            return [{"name": t.name, "description": t.description} for t in tools]
        except Exception as exc:
            raise HTTPException(503, type(exc).__name__) from exc

    static = ROOT / "backend" / "static"
    if static.exists():
        app.mount("/", StaticFiles(directory=str(static), html=True), name="dashboard")
    else:
        @app.get("/")
        async def index():
            return {"message": "Run scripts/deploy_frontend.ps1 to build the dashboard."}
    return app
