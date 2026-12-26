# Deep execution tracing

## Capture levels

Open **Run** and choose a capture level under **Execution tracing**.

| Level | Capture |
| --- | --- |
| Off | Existing Timeline events only. |
| Graph, model and tool boundaries | Graph values, updates, messages, tasks, checkpoints, tool and custom stream events, plus model and tool request/result/error/duration records. |
| Maximum detail | All boundary records plus Python call, line, return and exception events in the lab and selected agent libraries. |

Boundary capture is enabled by default in the dashboard. API clients must
explicitly request it. Maximum detail is opt-in because line tracing can
significantly increase runtime and memory use.

## Inspecting a recording

1. Build an agent and open Run.
2. Select the capture level and adjust Trace limits if needed.
3. Run the agent. Open **Inspect → Deep trace**.
4. Select an event kind or search payloads, function names and file paths.
5. Select a row to inspect its captured JSON. Use Previous and Next to page
   through matching events. While a run is active the view refreshes periodically.
6. Select a saved run from the run selector. Completed recordings can be
   downloaded as JSON Lines.

Timeline remains a compact view of the existing event stream. Deep trace has a
separate local recording and does not depend on the Timeline's in-memory
event buffer.

## Event contents

Every record has a sequence number, elapsed milliseconds, kind, category and
data. Sequence numbers describe the order the lab recorded events. Concurrent
operations may overlap.

| Kind | Contents |
| --- | --- |
| model_call | Call ID, model type, messages, system message, tool schemas and available settings. |
| model_result / model_error | Result or error, associated with the call ID. |
| model_duration | Elapsed time for the model wrapper. |
| tool_call | Call ID and tool-call arguments. |
| tool_result / tool_error / tool_duration | Tool output, error or elapsed time. |
| graph_values / graph_updates | Graph state snapshots and node updates, with namespace. |
| graph_messages | Message chunks and metadata from the graph stream. |
| graph_tasks / graph_checkpoints | Task and checkpoint events exposed by LangGraph. |
| graph_tools / graph_custom | Tool and custom events emitted by LangGraph. |
| python_frame | Python function, module, source file, line, previous line, event type, changed and removed local variables, and object identities where available. Return and exception events include their captured values. |

Python line events occur before the indicated line executes. Changes in a
line event generally reflect execution since the previous line. Object IDs
are process-local identities and can be reused after an object is freed.
An async function may yield and resume, creating multiple call/return
observations for the same coroutine.

## Capture scope and limitations

The line tracer covers Python modules whose names start with `backend.`,
`deepagents`, `langchain`, `langgraph` or `mcp`. The lab's local tool
functions also install a scoped tracer in worker threads when the run context
is propagated. Other worker threads and separate processes are not
automatically traced. The MCP server's internal execution requires a separate
debugger or server-side instrumentation. Client-side tool arguments and
results are captured at the boundary.

Python tracing observes Python frame locals and reachable stored attributes.
It does not observe every heap allocation, CPU instruction, C extension
operation, OS memory write, network packet or provider-internal operation.
Properties are not evaluated to avoid side effects. Objects without a
visible attribute dictionary may only show their type and identity.
Changes inside objects deeper than the configured snapshot limits can be
missed. Native graph events depend on the installed SDK version.

If another Python tracer is active, such as a debugger using `sys.settrace`,
the lab leaves it in place and reports that Python line capture was skipped.
Boundary capture still works. Run the backend normally to use the lab's
line tracer, or use the debugger to inspect those frames directly.

## Limits and privacy

The event and disk budgets are divided between Python events (75%) and
boundary events (25%) in Maximum detail. Boundary-only capture uses the full
budget. When a category reaches its limit, recording for that category stops
and the inspector reports the reason. Increase the limits for longer runs.
The snapshot depth, collection size, string length and internal node budget
also limit individual values. Truncation markers appear in the payload.

Recordings may contain prompts, user messages, tool results, source paths and
other private data. Credentials are redacted on a best-effort basis using
field names and known secret values. Review a recording before sharing it.
Files are local and are not encrypted by the lab. Keep the backend bound to
loopback and restrict access to the project directory.

Completed files are stored in `data/traces/<run-id>.jsonl` with a matching
JSON manifest. The manifest records limits, counts, warnings and completion
status. The lab does not automatically delete old recordings. Remove files
only when they are no longer needed and no run is writing to them. A process
crash may leave a JSONL file without a manifest.

## API and implementation

The run and resume endpoints accept an optional `trace` object with
`enabled`, `python_lines`, `max_events`, `max_megabytes`, `max_depth`,
`max_items` and `max_string`.

| Endpoint | Purpose |
| --- | --- |
| GET /api/traces | List recent active and saved traces. |
| GET /api/traces/{run_id} | Read a page. Parameters are `after`, `limit`, `kind` and `query`. |
| GET /api/traces/{run_id}/download | Download a completed JSONL recording. |

The page response includes `next_after`, `has_more`, `status` and
`events`. The cursor counts scanned records, including records excluded by
filters.

The implementation lives in `backend/debugging/deep_trace.py`,
`backend/middleware/deep_observe.py` and `backend/runtime.py`. The middleware
captures model and tool boundaries. The runtime records graph stream events.
The scoped Python tracer records frame changes. The frontend controls and
viewer are in `frontend/src/TraceInspector.tsx`.

For debugging, use a short scripted calculator experiment first. Select
Maximum detail, then filter for `python_frame` and search for `calculate`.
If the Python budget is exhausted before the function is reached, increase
the budget or use a debugger breakpoint in the tool.
