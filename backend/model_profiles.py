"""Reusable model settings and host-protected provider credentials."""
import ctypes
import os
from contextlib import closing
from datetime import datetime, timezone
import json
import sqlite3
from uuid import uuid4

from pydantic import SecretStr

from backend.agent_profiles import AgentProfileStore, ProfileNameConflict, ProfileNotFound
from backend.config import AgentProfileWrite, SessionConfig, MODEL_FIELDS


class _Blob(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("data", ctypes.POINTER(ctypes.c_ubyte))]


def _dpapi(data: bytes, decrypt=False) -> bytes:
    source = (ctypes.c_ubyte * len(data)).from_buffer_copy(data)
    incoming, outgoing = _Blob(len(data), source), _Blob()
    crypt = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    fn = crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    fn.argtypes = [ctypes.POINTER(_Blob), ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
                   ctypes.c_void_p, ctypes.c_uint32, ctypes.POINTER(_Blob)]
    fn.restype = ctypes.c_int
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    if not fn(ctypes.byref(incoming), None, None, None, None, 1, ctypes.byref(outgoing)):
        raise OSError("Windows credential protection failed")
    try:
        return ctypes.string_at(outgoing.data, outgoing.size)
    finally:
        kernel.LocalFree(outgoing.data)


def protect_key(value: str) -> bytes:
    if os.name == "nt":
        return b"dpapi:" + _dpapi(value.encode())
    from cryptography.fernet import Fernet
    key = os.environ.get("LAB_MODEL_ENCRYPTION_KEY")
    if not key:
        raise ValueError("Set LAB_MODEL_ENCRYPTION_KEY to a Fernet key to store provider credentials.")
    return b"fernet:" + Fernet(key.encode()).encrypt(value.encode())


def reveal_key(value: bytes) -> str:
    if value.startswith(b"dpapi:") and os.name == "nt":
        return _dpapi(value[6:], decrypt=True).decode()
    if value.startswith(b"fernet:"):
        from cryptography.fernet import Fernet
        key = os.environ.get("LAB_MODEL_ENCRYPTION_KEY")
        if not key:
            raise ValueError("The model encryption key is unavailable.")
        return Fernet(key.encode()).decrypt(value[7:]).decode()
    raise ValueError("Stored model credentials cannot be opened on this host.")


class ModelProfileStore(AgentProfileStore):
    def __init__(self, path):
        super().__init__(path)
        with closing(self.connect()) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS model_secrets (id TEXT PRIMARY KEY, secret BLOB NOT NULL)")

    def _with_key_flag(self, profile):
        with closing(self.connect()) as db:
            profile["has_key"] = db.execute("SELECT 1 FROM model_secrets WHERE id=?", (profile["id"],)).fetchone() is not None
        return profile

    def list(self):
        return [self._with_key_flag(p) for p in super().list()]

    def get(self, profile_id):
        return self._with_key_flag(super().get(profile_id))

    def save(self, profile: AgentProfileWrite, profile_id=None):
        secret = profile.config.api_key
        needs_key = profile.config.mode == "gemini" or (profile.config.mode == "azure" and profile.config.azure_auth == "key")
        encrypted = protect_key(secret.get_secret_value()) if needs_key and secret and secret.get_secret_value() else None
        config = json.dumps(profile.config.model_dump(mode="json", include=MODEL_FIELDS), ensure_ascii=False)
        now = datetime.now(timezone.utc).isoformat()
        with closing(self.connect()) as db, db:
            try:
                if profile_id is None:
                    profile_id = uuid4().hex
                    db.execute("INSERT INTO agent_profiles VALUES (?, ?, ?, ?, ?, ?)",
                               (profile_id, profile.name, profile.description, config, now, now))
                else:
                    previous = db.execute("SELECT config FROM agent_profiles WHERE id=?", (profile_id,)).fetchone()
                    if not previous:
                        raise ProfileNotFound()
                    old = SessionConfig.model_validate_json(previous[0])
                    if (old.mode, old.azure_auth, old.azure_endpoint) != (profile.config.mode, profile.config.azure_auth, profile.config.azure_endpoint):
                        db.execute("DELETE FROM model_secrets WHERE id=?", (profile_id,))
                    db.execute("UPDATE agent_profiles SET name=?, description=?, config=?, updated_at=? WHERE id=?",
                               (profile.name, profile.description, config, now, profile_id))
                if encrypted:
                    db.execute("INSERT OR REPLACE INTO model_secrets VALUES (?, ?)", (profile_id, encrypted))
                elif profile.config.mode == "scripted" or (profile.config.mode == "azure" and profile.config.azure_auth == "entra"):
                    db.execute("DELETE FROM model_secrets WHERE id=?", (profile_id,))
            except sqlite3.IntegrityError as exc:
                raise ProfileNameConflict() from exc
        return self.get(profile_id)

    def delete(self, profile_id):
        with closing(self.connect()) as db, db:
            if not db.execute("DELETE FROM agent_profiles WHERE id=?", (profile_id,)).rowcount:
                raise ProfileNotFound()
            db.execute("DELETE FROM model_secrets WHERE id=?", (profile_id,))

    def resolve(self, config: SessionConfig) -> SessionConfig:
        profile = self.get(config.model_profile_id)
        with closing(self.connect()) as db:
            row = db.execute("SELECT secret FROM model_secrets WHERE id=?", (config.model_profile_id,)).fetchone()
        key = SecretStr(reveal_key(row[0])) if row else None
        return config.model_copy(update={**{k: v for k, v in profile["config"].items() if k in MODEL_FIELDS}, "api_key": key})
