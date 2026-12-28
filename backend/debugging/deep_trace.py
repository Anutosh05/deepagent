"""Opt-in, local execution tracing for the lab.

Python line events describe changes since the previous line. Native code,
remote processes and uninstrumented worker threads are outside this scope.
"""
import base64
import contextvars
from functools import wraps
import json
import math
import re
import sys
import threading
import time
from collections.abc import Mapping
from itertools import islice
from datetime import date, datetime
from pathlib import Path
from uuid import UUID

from pydantic import SecretBytes, SecretStr
from backend.debugging.trace_context import describe_event

active_trace = contextvars.ContextVar("active_deep_trace", default=None)
_thread_state = threading.local()
_sensitive = re.compile(
    r"(?:api.?key|authorization|password|passwd|secret|credential|access.?token|"
    r"refresh.?token|auth.?token|sas.?token|access.?key|subscription.?key|connection.?string|"
    r"bearer|private.?key|cookie|signature|^_?token$)", re.I)
_bearer = re.compile(r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]+")
_key = re.compile(r"\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,})\b")
_jwt = re.compile(r"\beyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b")
_modules = ("backend.", "deepagents", "langchain", "langgraph", "mcp")


class Snapshot:
    def __init__(self, options, secrets=()):
        self.options = options
        self.secrets = tuple(s for s in secrets if isinstance(s, str) and s)

    def string(self, value):
        for secret in self.secrets:
            value = value.replace(secret, "[REDACTED]")
        value = _jwt.sub("[REDACTED]", _key.sub("[REDACTED]", _bearer.sub("Bearer [REDACTED]", value)))
        limit = self.options.max_string
        return value if len(value) <= limit else value[:limit] + f"… [truncated {len(value)-limit} characters]"

    def redact_json(self, obj, key=""):
        """Redact JSON data while preserving its structure for live consumers."""
        if _sensitive.search(str(key)):
            return "[REDACTED]"
        if isinstance(obj, str):
            return self.string(obj)
        if isinstance(obj, dict):
            return {k: self.redact_json(v, k) for k, v in obj.items()}
        if isinstance(obj, list):
            return [self.redact_json(v) for v in obj]
        return obj

    def value(self, obj, depth=0, seen=None, key="", budget=None):
        budget = [5000] if budget is None else budget
        budget[0] -= 1
        if budget[0] < 0:
            return {"$truncated": "snapshot node budget"}
        if _sensitive.search(str(key)):
            return "[REDACTED]"
        if isinstance(obj, (SecretStr, SecretBytes)):
            return "[REDACTED]"
        if isinstance(obj, float) and not math.isfinite(obj):
            return str(obj)
        if obj is None or isinstance(obj, (bool, int, float)):
            return obj
        if isinstance(obj, str):
            return self.string(obj)
        if isinstance(obj, (datetime, date, Path, UUID)):
            return self.string(str(obj))
        if isinstance(obj, bytes):
            for secret in self.secrets:
                obj = obj.replace(secret.encode(), b"[REDACTED]")
            n = self.options.max_string * 3 // 4
            return {"$type": "bytes", "length": len(obj),
                    "base64": base64.b64encode(obj[:n]).decode(), "truncated": len(obj) > n}
        seen = {} if seen is None else seen
        identity = id(obj)
        name = f"{type(obj).__module__}.{type(obj).__qualname__}"
        if identity in seen:
            return {"$ref": seen[identity]}
        ref = hex(identity)
        if depth >= self.options.max_depth:
            return {"$type": name, "$id": ref, "$truncated": "depth"}
        seen[identity] = ref
        limit = self.options.max_items
        try:
            if isinstance(obj, Mapping):
                result = {}
                for i, (k, v) in enumerate(obj.items()):
                    if i >= limit:
                        result["$truncated"] = f"{len(obj)-limit} entries"
                        break
                    label = str(k) if isinstance(k, (str, int, float, bool)) else type(k).__name__
                    result[self.string(label)] = self.value(v, depth+1, seen, label, budget)
                return result
            if isinstance(obj, (list, tuple, set, frozenset, deque_type)):
                result = [self.value(v, depth+1, seen, budget=budget) for v in islice(obj, limit)]
                if len(obj) > limit:
                    result.append({"$truncated": f"{len(obj)-limit} items"})
                return result
            # Read stored attributes without calling properties or custom repr.
            attrs = vars(obj) if hasattr(obj, "__dict__") else {}
            result = {"$type": name, "$id": ref}
            if attrs:
                result["attributes"] = self.value(attrs, depth+1, seen, budget=budget)
            return result
        except Exception as exc:
            return {"$type": name, "$id": ref, "$unavailable": type(exc).__name__}


from collections import deque as deque_type


class TraceLog:
    def __init__(self, path, options, secrets=(), metadata=None):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.options = options
        self.snapshot = Snapshot(options, secrets)
        self.metadata = metadata or {}
        self.file = self.path.open("wb")
        self.lock = threading.RLock()
        self.offsets = []
        self.counts = {"python": 0, "boundary": 0}
        self.kinds = {}
        self.sizes = {"python": 0, "boundary": 0}
        self.stopped = {}
        self.warnings = []
        self.started = time.perf_counter()
        self.closed = False

    def warn(self, message):
        with self.lock:
            if message not in self.warnings:
                self.warnings.append(message)

    def record(self, kind, data, category="boundary", serialized=False):
        with self.lock:
            if self.closed or category in self.stopped:
                return
            # Reserve a quarter of the budget for model/tool and graph boundaries.
            fraction = (.75 if category == "python" else .25) if self.options.python_lines else 1
            event_limit = max(1, int(self.options.max_events * fraction))
            byte_limit = int(self.options.max_megabytes * 1024 * 1024 * fraction)
            if self.counts[category] >= event_limit:
                self.stopped[category] = "event limit reached"
                return
            try:
                try:
                    context = describe_event(kind, data)
                except Exception:
                    context = {"summary": kind, "trigger": "Context unavailable"}
                if isinstance(data, dict) and data.get("runtime_context"):
                    context["runtime"] = data["runtime_context"]
                row = {"seq": len(self.offsets)+1, "ms": round((time.perf_counter()-self.started)*1000, 3),
                       "kind": kind, "category": category,
                       "context": {k: self.snapshot.value(v, key=k) for k, v in context.items()},
                       "data": data if serialized else self.snapshot.value(data)}
                line = (json.dumps(row, ensure_ascii=True, allow_nan=False) + "\n").encode()
            except Exception as exc:
                self.warn("Snapshot failed: " + type(exc).__name__)
                return
            if self.sizes[category]+len(line) > byte_limit:
                self.stopped[category] = "byte limit reached"
                return
            offset = self.file.tell()
            try:
                self.file.write(line)
            except OSError as exc:
                self.stopped[category] = "write failed"
                self.warn("Trace write failed: " + type(exc).__name__)
                return
            self.offsets.append((offset, len(line)))
            self.counts[category] += 1
            self.kinds[kind] = self.kinds.get(kind, 0) + 1
            self.sizes[category] += len(line)

    def status(self):
        with self.lock:
            return {"count": len(self.offsets), "counts": dict(self.counts), "kinds": dict(self.kinds), "bytes": sum(self.sizes.values()),
                    "stopped": dict(self.stopped), "warnings": list(self.warnings),
                    "closed": self.closed, **self.metadata}

    def page(self, after=0, limit=100, kind="", query="", category=""):
        with self.lock:
            if not self.closed:
                self.file.flush()
            offsets = self.offsets[after:]
        # Search outside the write lock so a large query does not block recording.
        with self.path.open("rb") as reader:
            rows = []
            cursor = after
            for offset, length in offsets:
                reader.seek(offset)
                row = json.loads(reader.read(length))
                cursor += 1
                if (not kind or row["kind"] == kind) and (not category or row["category"] == category) and (not query or query.lower() in json.dumps(row).lower()):
                    rows.append(row)
                    if len(rows) >= limit:
                        break
        return {"status": self.status(), "events": rows, "next_after": cursor,
                "has_more": cursor < after + len(offsets)}

    def close(self):
        with self.lock:
            if self.closed:
                return
            try:
                self.file.close()
            except OSError as exc:
                self.warn("Trace close failed: " + type(exc).__name__)
            self.closed = True
            try:
                self.path.with_suffix(".json").write_text(json.dumps(self.status()), encoding="utf-8")
            except OSError as exc:
                self.warn("Trace manifest failed: " + type(exc).__name__)


class TraceArchive:
    """Read a completed trace after a backend restart."""
    def __init__(self, path):
        self.path = Path(path)
        self.manifest = json.loads(self.path.with_suffix(".json").read_text(encoding="utf-8"))
        self.offsets = []
        with self.path.open("rb") as source:
            while True:
                offset = source.tell()
                line = source.readline()
                if not line:
                    break
                self.offsets.append((offset, len(line)))

    def status(self):
        return self.manifest

    def page(self, after=0, limit=100, kind="", query="", category=""):
        with self.path.open("rb") as source:
            rows = []
            cursor = after
            for offset, length in self.offsets[after:]:
                source.seek(offset)
                row = json.loads(source.read(length))
                cursor += 1
                if (not kind or row["kind"] == kind) and (not category or row["category"] == category) and (not query or query.lower() in json.dumps(row).lower()):
                    rows.append(row)
                    if len(rows) >= limit:
                        break
        return {"status": self.status(), "events": rows, "next_after": cursor, "has_more": cursor < len(self.offsets)}


def _dispatch(frame, event, arg):
    tracer = active_trace.get()
    if tracer is None:
        return None
    module = frame.f_globals.get("__name__", "")
    if not module.startswith(_modules) or module.startswith("backend.debugging.deep_trace"):
        return None
    return tracer.frame_event(frame, event, arg)


class PythonTrace:
    def __init__(self, log):
        self.log = log
        self.frames = {}
        self.next_frame = 0

    def frame_event(self, frame, event, arg):
        if "python" in self.log.stopped:
            return None
        try:
            ident = id(frame)
            if ident not in self.frames:
                self.next_frame += 1
                self.frames[ident] = (self.next_frame, {}, {}, None)
            frame_id, previous, previous_ids, previous_line = self.frames[ident]
            # Snapshot each local independently so mutations inside containers are visible.
            current = {name: self.log.snapshot.value(value, key=name)
                       for name, value in frame.f_locals.items()}
            identities = {name: {"id": hex(id(value)), "type": type(value).__name__}
                          for name, value in frame.f_locals.items()
                          if not isinstance(value, (str, bytes, int, float, bool, type(None)))
                          and not _sensitive.search(name)}
            changed = {name: value for name, value in current.items()
                       if name not in previous or previous[name] != value or previous_ids.get(name) != identities.get(name)}
            removed = [name for name in previous if name not in current]
            parent = self.frames.get(id(frame.f_back)) if frame.f_back else None
            data = {"frame_id": frame_id, "parent_frame": parent[0] if parent else None,
                    "parent_address": id(frame.f_back) if frame.f_back else None,
                    "parent_function": frame.f_back.f_code.co_qualname if parent else None,
                    "frame_address": ident, "module": frame.f_globals.get("__name__"),
                    "function": frame.f_code.co_qualname, "file": frame.f_code.co_filename,
                    "line": frame.f_lineno, "previous_line": previous_line,
                    "event": event, "locals_changed": changed, "locals_removed": removed,
                    "local_objects": {name: identities[name] for name in changed if name in identities}}
            if event == "return":
                data["return"] = self.log.snapshot.value(arg)
            elif event == "exception":
                data["exception_type"] = arg[0].__name__
                data["exception"] = self.log.snapshot.string(str(arg[1]))
            self.log.record("python_frame", data, "python", serialized=True)
            if event == "return":
                self.frames.pop(ident, None)
            else:
                self.frames[ident] = (frame_id, current, identities, frame.f_lineno if event == "line" else previous_line)
        except Exception as exc:
            self.log.warn("Python frame snapshot failed: " + type(exc).__name__)
        return self.frame_event


class TraceScope:
    """Install a thread-local dispatcher without replacing an existing debugger."""
    def __init__(self, log):
        self.log = log
        self.token = None
        self.installed = False

    def __enter__(self):
        if not self.log.options.python_lines:
            return self
        current = sys.gettrace()
        if current is not None and current is not _dispatch:
            self.log.warn("Python line tracing skipped because a debugger or another tracer is active.")
            return self
        self.token = active_trace.set(PythonTrace(self.log))
        _thread_state.users = getattr(_thread_state, "users", 0) + 1
        if current is None:
            sys.settrace(_dispatch)
        self.installed = True
        return self

    def __exit__(self, *_):
        if self.installed:
            active_trace.reset(self.token)
            _thread_state.users -= 1
            if not _thread_state.users and sys.gettrace() is _dispatch:
                sys.settrace(None)


def trace_boundary(kind, data):
    sink = boundary_sink.get()
    if sink:
        sink.record(kind, data)


# Kept separate from the Python tracer so boundaries work with a debugger too.
boundary_sink = contextvars.ContextVar("deep_trace_boundary_sink", default=None)


def trace_worker(fn):
    """Install scoped tracing inside a lab tool's executor thread when requested."""
    @wraps(fn)
    def wrapped(*args, **kwargs):
        log = boundary_sink.get()
        if log and log.options.python_lines and sys.gettrace() is None:
            with TraceScope(log):
                return fn(*args, **kwargs)
        return fn(*args, **kwargs)
    return wrapped
