import asyncio
import json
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
from backend.config import SessionConfig, RunRequest, ResumeRequest
from backend.runtime import Lab
from backend.debugging.inspectors import safe_json, source_map
from backend.mcp.client import discover_tools

ROOT = Path(__file__).resolve().parents[2]

def create_app():
    @asynccontextmanager
    async def lifespan(app):
        (ROOT / "data").mkdir(exist_ok=True)
        async with aiosqlite.connect(str(ROOT / "data" / "checkpoints.sqlite")) as db:
            saver = AsyncSqliteSaver(db)
            await saver.setup()
            app.state.lab = Lab(saver, InMemoryStore())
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
        # Reject browser requests from other origins to the loopback service.
        origin = request.headers.get("origin")
        allowed = {"http://127.0.0.1:8000", "http://localhost:8000",
                   "http://127.0.0.1:5173", "http://localhost:5173"}
        if origin and origin not in allowed:
            return JSONResponse(status_code=403, content={"detail": "Origin denied"})
        host = request.headers.get("host", "").split(":")[0]
        if host not in {"127.0.0.1", "localhost"}:
            return JSONResponse(status_code=403, content={"detail": "Host denied"})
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
            return await app.state.lab.configure(config)
        except Exception as exc:
            raise HTTPException(400, detail="Configuration failed: " + type(exc).__name__) from exc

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
                                      {"messages": [{"role": "user", "content": req.message}]})
            return {"run_id": rid}
        except (KeyError, ValueError) as exc:
            raise HTTPException(400, str(exc)) from exc

    @app.post("/api/resume")
    async def resume(req: ResumeRequest):
        try:
            return {"run_id": app.state.lab.start(req.session_id, req.thread_id,
                                                   Command(resume={"decisions": req.decisions}))}
        except (KeyError, ValueError) as exc:
            raise HTTPException(400, str(exc)) from exc

    @app.get("/api/runs/{rid}/events")
    async def events(rid: str, after: int = 0):
        run = app.state.lab.runs.get(rid)
        if not run:
            raise HTTPException(404, "Run not found")
        async def generate():
            cursor = after
            while True:
                for event in list(run.events):
                    if event["seq"] > cursor:
                        cursor = event["seq"]
                        yield "data: " + json.dumps(event) + "\n\n"
                if run.status != "running":
                    break
                await asyncio.sleep(0.15)
        return StreamingResponse(generate(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache"})

    @app.post("/api/runs/{rid}/cancel")
    async def cancel(rid: str):
        run = app.state.lab.runs.get(rid)
        if not run:
            raise HTTPException(404, "Run not found")
        if run.task and not run.task.done():
            run.task.cancel()
        return {"ok": True}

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
