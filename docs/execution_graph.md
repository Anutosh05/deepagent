# Live execution graph

Build an agent, run it, and open **Inspect → Graph → Live execution**. The
dashboard opens the graph when a run starts. The graph grows as events arrive,
even when Deep trace is disabled. The separate **Compiled topology** view shows
possible graph routes from the SDK.

## Reading the graph

Each card represents one observed boundary. Cards are ordered by capture time
from top to bottom. Colors identify graph, middleware, model, tool, message,
state, checkpoint and runtime events. The card shows the sender and receiver
when reported by the runtime. Select it to inspect the trigger, graph scope,
step, IDs and captured payload. Message routes identify the role, sender,
recipient, content and tool calls when available.

Select an arrow to inspect the source and destination payloads. Solid links use
an invocation, tool-call, task, enclosing middleware or node association.
Dashed links indicate observed order or a path through filtered events. An
ordering link does not prove a causal dependency, especially during parallel
execution. The default shows one parent per event. Enable **All links** to
display all recorded associations.

Select multiple category chips to narrow the graph. **Middleware + tools**
selects both categories together. Open **Choose specific event types** to
include or exclude individual events within each selected category, such as
`tool_call` and `tool_result`. Search combines with these filters. **Select all**
resets the category and event-type filters. **Clear** deselects all categories.
Hidden events remain in the underlying recording.

Drag cards to arrange them, pan or zoom the canvas, and use **Fit view** or
**Reset positions** as needed. **Follow live** tracks the newest visible event.
Selecting a card or connection pauses following so the inspector stays in place.
The inspector appears beside the canvas when space permits. Its previous and
next controls navigate visible events. **Focus mode** expands the workspace
and hides the experiment sidebar. Press Escape to exit focus mode.
Use **Hide inspector** to give the canvas more room and **Show inspector** to
restore it. Selecting a card or connection also reopens the inspector.
The workspace sidebar can be collapsed from the top bar or graph controls.
Its preference is saved in the browser.

Use **Full screen** to dedicate the viewport to the graph and node inspector.
Select a node or connection to view its details in the right panel. Drag the
divider to resize the panels, or focus it and use the arrow keys. On narrow
screens the panels stack vertically. **Filters** opens the event controls
without leaving full screen. Use **Exit full screen** or Escape to return.

## Captured boundaries

The runtime records submission and completion, LangGraph task scheduling and
completion, state updates and snapshots, checkpoints, custom events, tool
stream events, and model and tool invocation boundaries. Instrumented middleware
records hook entry, exit and errors with inputs and outputs. Hooks in the
assembled main-agent middleware stack are instrumented, including SDK defaults.
The lab also observes its custom middleware and model/tool wrappers.

Streamed chunks for the same message and graph scope update one card. Native
message chunks remain available in Deep trace when enabled. Parallel tool calls
are correlated by tool-call ID where the SDK supplies it.

The graph observes SDK boundaries. It cannot show every operation inside a
provider, remote MCP server, native library or an uninstrumented nested agent.
Some SDK events do not supply sender, receiver or causal IDs. Those connections
use observed order or report unknown attribution. SDK middleware interception
depends on the installed Deep Agents construction API. If that API changes,
the lab falls back to instrumenting explicitly supplied middleware. The graph
still receives native graph events.

## Export and retention

**JSON** and **Mermaid** export the full captured event graph. **SVG** exports
the currently visible layout, including dragged positions and visible links.
Exports can contain sensitive prompts, tool results and state. Known credential
fields and configured provider keys are redacted in flow snapshots. Review
exports before sharing them.

Completed runs and their flow events are saved in `data/run_history.sqlite`.
Open the History tab to reopen or delete a saved run. History stores captured
prompts and output locally and has no automatic retention limit. Deleting a
saved run does not delete its checkpoint thread. If the backend stops during
execution, the unfinished run may be absent from history.
Snapshots have depth, item, string
and node-budget limits and mark truncated values. Large runs can consume
significant memory. Use Deep trace for a separate on-disk trace when needed.
Live graph capture stops at 20,000 events or 64 MB of serialized event data.
The dashboard shows a warning and the run result reports omitted events.
History exports are available in the History view and can contain prompts and
tool output. Review exports before sharing.

## API and implementation

`GET /api/runs/{run_id}/flow?after=0&limit=200` returns ordered flow events,
`next_after`, `has_more` and run status. The cursor is the flow event ID.
The existing run SSE stream also delivers `flow` events and revisions of
streamed messages. Fetching pages recovers the current retained history.

`backend/debugging/execution_flow.py` creates events and associations.
`backend/middleware/flow_hooks.py` instruments middleware hooks during agent
construction. `backend/middleware/deep_observe.py` captures model and tool
boundaries. `backend/runtime.py` consumes graph streams and manages run
events. `frontend/src/ExecutionGraph.tsx` renders the interactive graph.

## Identifying parallel calls

Use the run ID to identify the recording. Each graph numbers its own events
starting at one. A thread can contain several runs when you explicitly continue
a conversation. Events from earlier turns may appear inside a state snapshot or
model input on that thread.

Parallel tasks can share a node name. The inspector uses task IDs from the
runtime checkpoint namespace and matches tool messages and updates by tool-call
ID within the graph namespace. If the runtime does not identify a task and
multiple candidates are active, the graph avoids guessing from the node name.
Older recordings retain their original links. Repeat the run to capture corrected
parallel task associations.
