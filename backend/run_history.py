"""Local archive of completed run results and captured flow events."""
import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path


class RunHistory:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as db, db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS runs (
                    id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, status TEXT NOT NULL,
                    finished_at TEXT NOT NULL, result TEXT NOT NULL, config TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS flow_events (
                    run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
                    event_id INTEGER NOT NULL, event TEXT NOT NULL,
                    PRIMARY KEY (run_id, event_id)
                );
            """)

    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        return db

    def save(self, run, config):
        with run.lock:
            rows = [(run.id, event["data"]["id"], json.dumps(event["data"], ensure_ascii=False))
                    for event in run.flow_events]
            result = json.dumps(run.result, ensure_ascii=False)
        settings = run.flow.snapshot.redact_json(config.model_dump(mode="json", exclude={"api_key"}))
        with closing(self.connect()) as db, db:
            db.execute("INSERT INTO runs VALUES (?, ?, ?, ?, ?, ?)",
                       (run.id, run.thread_id, run.status, datetime.now(timezone.utc).isoformat(),
                        result, json.dumps(settings, ensure_ascii=False)))
            db.executemany("INSERT INTO flow_events VALUES (?, ?, ?)", rows)

    def list(self, limit=100):
        with closing(self.connect()) as db:
            return [dict(row) for row in db.execute(
                "SELECT id, thread_id, status, finished_at FROM runs ORDER BY finished_at DESC LIMIT ?", (limit,))]

    def get(self, run_id):
        with closing(self.connect()) as db:
            row = db.execute("SELECT * FROM runs WHERE id=?", (run_id,)).fetchone()
            if row is None:
                return None
            data = dict(row)
            data["result"] = json.loads(data["result"])
            data["config"] = json.loads(data["config"])
            return data

    def page(self, run_id, after, limit):
        with closing(self.connect()) as db:
            rows = db.execute("SELECT event FROM flow_events WHERE run_id=? AND event_id>? ORDER BY event_id LIMIT ?",
                              (run_id, after, limit + 1)).fetchall()
            events = [json.loads(row["event"]) for row in rows[:limit]]
            return {"events": events, "next_after": events[-1]["id"] if events else after,
                    "has_more": len(rows) > limit}

    def delete(self, run_id):
        with closing(self.connect()) as db, db:
            return db.execute("DELETE FROM runs WHERE id=?", (run_id,)).rowcount > 0
