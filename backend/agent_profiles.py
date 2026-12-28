"""Durable, local agent definitions. Provider credentials are never stored here."""
import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from backend.config import AgentProfileWrite, SessionConfig, MODEL_FIELDS


class ProfileNotFound(Exception):
    pass


class ProfileNameConflict(Exception):
    pass


class AgentProfileStore:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as db, db:
            db.execute("""CREATE TABLE IF NOT EXISTS agent_profiles (
                id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
                description TEXT NOT NULL, config TEXT NOT NULL,
                created_at TEXT NOT NULL, updated_at TEXT NOT NULL
            )""")

    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        return db

    @staticmethod
    def unpack(row):
        if row is None:
            raise ProfileNotFound()
        profile = dict(row)
        # Apply current defaults when opening an older saved definition.
        profile["config"] = SessionConfig.model_validate_json(profile["config"]).model_dump(mode="json")
        return profile

    def list(self):
        with closing(self.connect()) as db:
            return [self.unpack(row) for row in db.execute("SELECT * FROM agent_profiles ORDER BY name COLLATE NOCASE")]

    def get(self, profile_id):
        with closing(self.connect()) as db:
            return self.unpack(db.execute("SELECT * FROM agent_profiles WHERE id = ?", (profile_id,)).fetchone())

    def save(self, profile: AgentProfileWrite, profile_id=None):
        now = datetime.now(timezone.utc).isoformat()
        excluded = {"api_key"} | (MODEL_FIELDS if profile.config.model_profile_id else set())
        config = json.dumps(profile.config.model_dump(mode="json", exclude=excluded), ensure_ascii=False)
        with closing(self.connect()) as db, db:
            try:
                if profile_id is None:
                    profile_id = uuid4().hex
                    db.execute("INSERT INTO agent_profiles VALUES (?, ?, ?, ?, ?, ?)",
                               (profile_id, profile.name, profile.description, config, now, now))
                else:
                    result = db.execute("UPDATE agent_profiles SET name=?, description=?, config=?, updated_at=? WHERE id=?",
                                        (profile.name, profile.description, config, now, profile_id))
                    if not result.rowcount:
                        raise ProfileNotFound()
            except sqlite3.IntegrityError as exc:
                raise ProfileNameConflict() from exc
        return self.get(profile_id)

    def delete(self, profile_id):
        with closing(self.connect()) as db, db:
            if not db.execute("DELETE FROM agent_profiles WHERE id=?", (profile_id,)).rowcount:
                raise ProfileNotFound()
