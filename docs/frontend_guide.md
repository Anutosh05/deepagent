# Deep Agents Lab frontend guide

## Purpose

The dashboard is a local workbench for building a Deep Agents graph, running a
thread, and examining the execution. It uses React, TypeScript, Vite and
React Flow. FastAPI serves the production build and the JSON and event APIs.
The interface uses static styling without animations or transitions.

## Workspace navigation

The experiment catalog is grouped by learning topic. Search matches titles and
descriptions. Expand a group and select an experiment to load its preset.
Selecting a preset resets the experiment settings while retaining the selected
saved model selection. Build the agent again after selecting a preset.

The workspace has three views.

1. **Configure** selects a saved model, capabilities, tools and
   middleware. **Build agent** creates a backend session and compiles the graph.
2. **Run** accepts a thread ID and a message. The build action opens this view
   after a successful build. **Run agent** opens the inspector and starts a run.
3. **Inspect** displays live events and provides access to graph, state, MCP,
   checkpoint and debugging views. Cancel a running execution here.

## Saved agent profiles

In Configure, enter an agent name and description, then select **Save profile**.
The profile includes the system prompt, model reference, tools, middleware and
capabilities. Building an agent with a name also saves its profile. Select a
profile to load it, edit it and select **Update profile** to save changes.
Loading a profile requires building a new runtime session.

Profiles are stored in `data/agent_profiles.sqlite`. The `data/` directory is
ignored by Git, so profiles survive ordinary pulls and backend restarts in the
same workspace. Git does not sync this database to another machine. Use
**Export JSON** and **Import JSON** to move a saved profile or keep a backup.
Exports contain the saved version, including the system prompt. Review it before
sharing. Agent exports contain a model ID. After importing on another host,
select the corresponding model from that host's library.

The local API provides `GET` and `POST /api/agent-profiles` and `GET`, `PUT`
and `DELETE /api/agent-profiles/{id}`. Profile names must be unique.

An info button beside a setting or view opens a keyboard-accessible dialog.
The Documentation button opens a searchable reference inside the dashboard.
Use Escape or the close button to dismiss an info dialog.

The header's Dark mode toggle switches the entire workspace and reference
between light and dark palettes. The browser saves the preference locally and
applies it on refresh. Open tabs on the same origin synchronize changes.
If browser storage is unavailable, the toggle works for the current page
until it is reloaded.

## Providers

| Provider | Configuration | Behavior |
| --- | --- | --- |
| Scripted | No credentials | Local deterministic model that follows the selected scenario when its tools are available. |
| Gemini | API key and model ID | Calls the configured Google model during a run. |
| Azure OpenAI | Resource endpoint, deployment, authentication and API format | Calls the configured Azure deployment during a run. |

Open **Add model** in the top bar to create, edit and test models in a
separate window. Save each model under a unique name and select that name in
Configure. See [Model library](model_library.md) for credential storage and
testing details. Azure requires an HTTPS resource root, deployment name and
API key or Microsoft Entra ID. Entra uses the credentials available to the
backend process. Provider requests can incur charges.

## Advanced settings

| Setting | Effect |
| --- | --- |
| Temperature | Sampling setting for providers that support it. Scripted mode ignores it. |
| Max output tokens | Requested response limit for the model. |
| Graph recursion limit | Bounds graph execution steps. A loop can hit this limit before completion. |
| Storage backend | Thread state stores virtual files per thread. State plus shared store routes /memories/ to the process-local store. |
| System prompt | Instructions passed to the agent. |
| Structured response | Uses the OrderReport schema with order_id, status and explanation. |
| Research subagent | Adds a researcher available for delegation. |
| Compiled subagent | Adds a reviewer implemented as a compiled LangGraph graph. |
| Human approval | Interrupts create_ticket before execution. |
| Memory instructions | Loads the reference AGENTS.md file during construction. |
| Skills | Makes reference skill instructions available to the agent. |
| Python tools | Exposes calculate, summarize_record and large_result. |
| MCP tools | Discovers tools from the local MCP server during construction. |
| Observe | Emits custom model and tool hook events. |
| Retry | Adds tool retry middleware with up to two retries. |
| Filter | Removes create_ticket from the model-visible tool list. Server-side authorization remains necessary. |
| Summarize | Compacts history at six messages, keeping three recent messages. |

The setup is marked out of date when settings change. Build again to apply them.
Some provider and SDK features depend on installed versions. The Inventory view
reports the versions in the backend environment.

## Running and inspecting

Leave **Thread ID** blank for a fresh conversation on each run. Choose
**Continue** or enter an existing thread ID to reuse checkpoint history.
Reusing a thread can bring earlier messages into model inputs, state and
checkpoints, even across different agent configurations. Approvals resume
on the original thread. Opening History leaves the next run's thread unchanged.

The inspector identifies the run and thread separately. Event numbers are
local to one run. For parallel tools, check the tool-call ID and graph task ID
beside the payload. Search either ID to follow one branch. Deep trace requires
an explicit recording selection when the active run has no capture.

| Inspector view | Use |
| --- | --- |
| Timeline | Select an event to see its payload and namespace. Filter by event type. |
| Graph | Explore the live execution timeline or switch to compiled topology for possible routes. |
| State | Inspect native values and updates emitted by the graph. |
| Middleware | Inspect the lab's custom hook events. The live graph also captures instrumented SDK middleware hooks. |
| MCP | List tools, resources and prompts. Manual calls permit only get_order, list_orders and search_documents. |
| Checkpoints | Load up to 30 saved snapshots for the current thread. |
| Approvals | Review the interrupted action and submit a decision for the same session and thread. |
| Sources | Locate installed Python source for create_deep_agent, create_agent and StateGraph. |
| Inventory | Inspect installed SDK versions and middleware classes. |

The compiled topology describes possible structure. The live graph and timeline record actual
execution. An interrupted run can be resumed from Approvals. The current UI
submits one decision at a time. A custom JSON decision is available for
supported cases. Inspect the pending action before approving it.

## Experiment catalog

| Experiment | What to inspect |
| --- | --- |
| Start an agent | Model activity and final response. |
| Call a tool | Tool request, result and subsequent model response. |
| Parallel tools | Multiple tool-call IDs in one model response and their results. |
| Plan with todos | The write_todos call and state updates. |
| Read and write files | Virtual write_file and read_file operations. |
| Load memory instructions | Reference instructions loaded into the prompt. Use a debugger to inspect SDK loading. |
| Discover skills | Skill metadata and access to the skill instructions. |
| Share stored files | Write and read /memories/note.txt. Try another thread in the same process. |
| Route backend paths | Observe the shared memory route selected by the composite backend. |
| Manage long context | Generate a large result. Summarization also requires enough messages to reach the trigger. |
| Return structured data | Inspect structured_response for the validated report. |
| Delegate to a graph | Follow the reviewer task into the compiled graph. |
| Look up an order | Inspect the get_order MCP request and result. |
| Search knowledge | Inspect the search_documents request and result. |
| Delegate to a subagent | Follow the researcher task and child namespace. |
| Approve a write | Interrupt create_ticket, inspect the action, then approve or reject. |
| Retry a failure | Observe the simulated fail_once tool. Use a fresh key or restart the MCP server to repeat the first failure. |
| Filter visible tools | Inspect model_request to see the filtered tool names. |
| Full pipeline | Follow planning, MCP, file operations, delegation and approval. |

MCP experiments require `run_mcp_server.py` on port 8001. Scripted sequences
only call tools that are available. Live models can choose different actions.

## Frontend implementation

| File | Responsibility |
| --- | --- |
| frontend/src/main.tsx | Workspace state, API requests, event streaming, configuration and inspection controls. |
| frontend/src/catalog.ts | Type definitions, default settings, experiment descriptions and view labels. |
| frontend/src/ui.tsx | Shared icons, field labels, info buttons and modal dialog. |
| frontend/src/help.ts | Contextual reference content for settings and views. |
| frontend/src/Documentation.tsx | Searchable in-app reference and experiment documentation. |
| frontend/src/style.css | Static design tokens, responsive layout and component styles. |
| frontend/vite.config.ts | Development server and /api proxy. |

The browser fetches presets from /api/presets. A build posts settings to
/api/sessions and receives a session ID and graph. The run endpoint returns a
run ID. An EventSource connection receives server-sent events until an end
event arrives. The UI keeps events in memory for inspection. The backend
retains a bounded event buffer per run.

## API reference

| Method and path | Purpose |
| --- | --- |
| GET /api/presets | Load runnable configurations. |
| GET /api/scenarios | List scripted tool sequences. |
| POST /api/sessions | Validate settings, discover optional MCP tools and compile an agent. |
| DELETE /api/sessions/{sid} | Remove a session when it has no active run. |
| POST /api/runs | Start with session_id, thread_id and message. |
| GET /api/runs/{rid}/events | Stream events. The optional after parameter selects a sequence cursor. |
| GET /api/runs/{rid}/result | Retrieve the current status and final answer, structured response and tool results. |
| POST /api/runs/{rid}/cancel | Cancel an active run. |
| POST /api/resume | Resume with session_id, thread_id and decisions. |
| GET /api/threads/{thread}/history | Load recent checkpoint snapshots. |
| GET /api/mcp/tools | Discover server tools. |
| GET /api/mcp/protocol | List MCP resources and prompts. |
| POST /api/mcp/invoke | Invoke an allowlisted read-only tool with name and arguments. |
| GET /api/sources | Find installed source locations. |
| GET /api/inventory | Inspect SDK versions and middleware. |

The backend accepts private-network hosts and validates browser origins.
The service has no multi-user authentication. Restrict access to a trusted LAN.

## Development and deployment

Timeline messages are grouped by message ID and graph scope. A streamed
message updates in place and is marked complete when the run ends. The event
stream uses revision IDs for replay through `after` or `Last-Event-ID`.
Deep trace retains individual graph message chunks for detailed inspection.

### Trace context and graph explorer

Open Inspect, then Deep trace after a run. Select an event to see its sender,
recipient, trigger, scope, graph node and step where the runtime reports them.
Message cards show roles, content, tool requests and reply IDs. Model requests
include available tools and settings. Tool events include arguments and IDs.
Select **Find related events** to search the recording for the invocation or
tool-call ID. Expand the raw payload for the original captured data. Checkpoint
events show the next nodes and state fields. Python events show source location,
frame IDs and changed locals in the raw payload.

The trace may lack an exact sender or trigger for some SDK events. Such fields
are marked unknown or not reported. Older recordings lack the new context fields.
The trace records observed boundaries and Python frames, and cannot observe
native code or remote processes. Truncation, redaction and capture limits apply.

Use the event kind, category and search filters to narrow the recording. After
the run closes, choose JSONL, JSON or CSV and export the current filters or the
entire trace. CSV stores context and payload as JSON cells. The download may
contain sensitive prompts and tool data. Review it before sharing.

Open Inspect, then Graph to follow the live execution timeline. Select a card
or arrow to inspect transferred data and correlation IDs. Drag cards, filter
events, or disable Follow live to navigate manually. Enable All links to show
every recorded parent connection. Switch to Compiled topology to inspect
possible routes and expand middleware paths. See [Live execution graph](execution_graph.md)
for capture boundaries, exports and limitations.

After running an agent, Inspect displays **Agent output** above the timeline.
The answer comes from the root graph's final state. Expand Tool results to view
the tools used during the current turn. Structured responses are displayed as
JSON. An interrupted run shows its approval status and can be resumed in
Approvals. Failed and cancelled runs show their status here as well.

If the event stream disconnects, the dashboard attempts to retrieve the result
from the result endpoint. The endpoint returns `running` until the run ends.
Completed results and graph events are also saved in the run archive.
The in-memory timeline and compiled graph are unavailable in archived views.

With the backend running, use the Vite development server from the frontend
directory.

~~~powershell
Set-Location frontend
npm ci
npm run dev
~~~

Open http://127.0.0.1:5173. Vite proxies /api to port 7986. For the backend-served
version, run the deployment script from the project root.

~~~powershell
powershell -ExecutionPolicy Bypass -File scripts\deploy_frontend.ps1
~~~

The script builds the frontend and replaces backend/static with the build.
Open http://127.0.0.1:7986 and refresh. If the backend started before the static
directory existed, restart it. Run the backend using
`.venv\Scripts\python.exe run_backend.py`.

## Troubleshooting

* **Connecting stays visible** — Check the backend process and port 7986.
  In development, confirm the Vite proxy points to the backend.
* **Build fails** — Check provider settings and the backend console. Azure
  needs a supported resource root, deployment and authentication.
* **MCP unavailable** — Start the separate server on port 8001 and rebuild.
  The backend can compile with a warning when discovery fails.
* **Run button disabled** — Build the current settings first.
* **Unexpected conversation history** — Use a new thread ID.
* **No events** — Check the backend console and stream status. Provider errors
  are reported by type to avoid exposing request details.
* **Approval fails** — Check the session and thread match the paused run and
  that the number of decisions matches the pending actions.
* **Old design appears** — Rebuild and deploy the frontend, then refresh the
  browser. Check backend/static/index.html for the current asset names.
* **Shared files disappear** — The shared store is in memory and resets when
  the backend restarts. SQLite checkpoints persist under data/.
