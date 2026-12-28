# Deep Agents Lab improvement roadmap

This is a proposed plan for the local learning and debugging workspace. The
existing implementation already provides agent profiles, scripted and provider
runs, a live execution graph, a full-screen inspector, trace exports, checkpoints,
approval handling and contextual documentation. The milestones below build on
those features. Estimates are relative engineering effort, and targets are
proposed acceptance criteria to validate with measurements.

## Current implementation status

The local model catalog, direct model test, history catalog, run export,
basic side-by-side run comparison, state snapshot comparison, graph time
filters, saved filters and live capture limits have been implemented.
Live data uses best-effort credential redaction. These additions cover parts
of the milestones below. Correlation guarantees, disk retention policy,
run import, guided lessons, large-run benchmarks and the remaining acceptance
criteria still require work. History may contain prompts and tool outputs.

## Priorities

| Priority | Work | Effort | Outcome |
| --- | --- | --- | --- |
| P0 | Establish a trustworthy capture contract | Medium | Reliable attribution and safe inspection |
| P1 | Make the graph responsive at scale | Medium | Fast navigation through large runs |
| P1 | Improve the full-screen workspace | Medium | Compare and inspect events without losing context |
| P1 | Separate reusable model profiles | Medium | Configure and test models independently of agents |
| P2 | Save and compare executions | Medium to large | Revisit and compare runs after restart |
| P2 | Improve experiments and debugging lessons | Medium | Reproducible learning and failure investigations |
| P3 | Optional advanced runtime diagnostics | Large | Deeper visibility where SDK support permits |

## 1. Capture correctness and privacy

Start with `backend/debugging/execution_flow.py`, `backend/runtime.py`,
`backend/middleware/flow_hooks.py` and the SSE route in `backend/api/app.py`.
The current graph records associations and observed ordering. IDs and scope
should be validated before treating an association as causal.

- Define a versioned event envelope with run, namespace, task, invocation,
  tool-call and revision identifiers. Distinguish explicit correlation,
  inferred association and observed order in both API and UI.
- Scope correlation maps to the appropriate run and nested execution. Test
  repeated tool IDs, retries, concurrent branches and resumed approvals.
  Preserve unknown attribution when evidence is missing.
- Apply one redaction policy to live events, graph snapshots, trace files and
  exports. Review raw timeline serialization as well as flow snapshots. Mark
  truncation and capture gaps visibly.
- Bound in-memory retention and expose dropped-event counters. Define reconnect
  behavior for expired cursors and make history recovery explicit. Keep capture
  failures isolated from agent execution.
- Replace repeated full-history SSE scans with a cursor-indexed event buffer or
  notification mechanism. Preserve revisions for streamed messages.

**Acceptance** — Parallel tools, nested agents, retry and approval fixtures
produce correctly scoped links. Secrets in test fixtures are absent from every
export path. Reconnecting after buffer rollover reports a gap or recovers it.
An instrumentation failure does not change the agent result.

## 2. Fast graph and full-screen workspace

Start with `frontend/src/ExecutionGraph.tsx`, `frontend/src/main.tsx` and
`frontend/src/style.css`. Keep the existing multi-select filters, draggable
divider, collapsed sidebars, live follow and theme support.

- Separate the event store, graph projection, viewport and inspector components.
  Use ID-indexed updates and batch rendering. Recompute graph topology only when
  relationships or filters change. Profile before choosing virtualization.
- Add time-range and actor filters, saved filter presets, and a clear indicator
  for hidden events. Show counts and distinguish a filtered path from a direct
  connection. Preserve dragged positions when filters change.
- Add a selected-event neighborhood view, jump to event, back/forward navigation
  and a lock for the inspector. Make following live activity opt-in while a
  user investigates an older event.
- Make full-screen layout robust with native fullscreen and viewport fallback,
  keyboard-accessible resizing, focus restoration, narrow layouts and dark
  mode. Add a reset-layout control and retain the split ratio locally.
- Load large payload sections on demand. Add searchable JSON, copy-path and
  copy-value controls, with truncation notices for large data.

**Acceptance** — Benchmark representative 100, 1,000 and 10,000 event runs on
a documented machine. Record filter latency, selection latency, frame rate and
memory. Proposed targets for the 1,000-event case are selection under 100 ms and
filter updates under 250 ms. Verify full-screen entry, Escape, fallback,
resizing and selection with desktop and narrow browser tests.

## 3. Explain information flow

- Provide an inspector summary with trigger, sender, receiver, payload type,
  scope and confidence of attribution. Show message roles, tool arguments and
  results in structured views with the raw JSON available.
- Add before/after state comparison for adjacent state revisions, showing
  changed keys and message changes. Avoid computing expensive diffs for every
  streamed chunk.
- Group middleware enter/exit pairs and tool invocations into expandable
  summaries. Show duration, errors, retry attempts and parallel branches.
- Link a graph event to its matching deep-trace event and checkpoint when IDs
  exist. Explain when no matching record was captured.

**Acceptance** — A learner can trace a scripted calculator call from model
request through tool arguments and result to the final answer. Parallel calls
remain distinguishable, and missing causal information is labeled.

## 4. Standalone model library

**Goal** — Add a dedicated **Models** location in the workspace. A model can be
configured, inspected and tested directly, then selected by any agent. Keep
agent instructions and tools in agent profiles. Keep provider connection
settings and generation defaults in model profiles.

### Model library and direct use

- Add a Models page with a searchable list, provider filters, and create,
  duplicate, edit, delete, import and export actions. Show the display name,
  provider, model or deployment ID and configuration status.
- Show a detail panel with connection settings, generation defaults, supported
  capabilities and the agents referencing the profile. Distinguish
  user-declared capabilities from capabilities verified by a test.
- Add a model playground that sends a prompt directly to the selected model
  without constructing an agent. Display the response, latency, errors and
  provider-reported usage when available. Require an explicit test action
  because live calls may incur charges.
- Offer a connection test with a small request and a clear timeout. Explain
  authentication, endpoint and deployment errors without exposing secrets.
  Scripted models should work without credentials.
- In agent configuration, add a model selector and a link to the selected
  profile. Provide explicit per-agent overrides for supported generation
  settings and show the effective configuration before building.

### Storage and API design

- Introduce a validated, versioned model profile with a stable ID, name,
  provider, model ID, Azure deployment and endpoint settings where applicable,
  authentication mode and generation defaults. Retain provider-specific fields
  only when valid for that provider.
- Store non-secret profiles in a local SQLite catalog. Keep API keys out of
  profile JSON, exports, logs and traces. Request credentials at runtime or
  resolve an explicitly configured environment credential reference. Existing
  Azure Entra authentication can use the current credential provider.
- Proposed routes include `GET/POST /api/model-profiles`,
  `GET/PUT/DELETE /api/model-profiles/{id}` and
  `POST /api/model-profiles/{id}/test`. Define a separate bounded endpoint
  for direct chat and streaming. Redact provider errors and validate Azure
  endpoints before making requests.
- Add a model profile reference to agent definitions. Resolve and validate the
  effective configuration when building an agent. Record the non-secret
  resolved settings with each run so later edits do not change its history.
- Preserve existing inline model settings during migration. Offer conversion
  to a profile and show changes before saving. Warn when deleting a referenced
  profile and require reassignment or an explicit inline copy.

### Acceptance

Create a scripted profile and test it from Models, then select it in two
agents. Restart the backend and verify the profile remains available. Verify
that editing a profile leaves completed runs unchanged, referenced deletion
is handled safely, and invalid imports or provider settings are rejected.
Test Azure key and Entra configuration paths with mocks. Verify secrets never
appear in profile responses, exports or trace data.

## 5. Durable run history and comparison

- Add a local run catalog containing timestamps, status, profile/config
  fingerprint, thread ID and capture settings. Store secrets outside the
  catalog. Define retention, deletion and disk budgets before enabling
  automatic archival.
- Persist selected run events using an append-only format with indexed
  pagination. Support opening a completed run read-only after restart.
  Preserve schema versions and provide a clear unsupported-version message.
- Add run search, pinning, export/import and side-by-side comparison of
  prompts, tool choices, latency and state changes. Validate imported files
  before displaying them.
- Keep live checkpoint state separate from historical records. Deleting a
  recorded run must not silently delete a checkpoint thread.

**Acceptance** — A saved run can be reopened after restart with the same
event IDs and graph. Retention and deletion are tested, and exported records
exclude configured credentials. Comparing two scripted runs highlights their
different tool paths.

## 6. Learning and experiment workflows

- Add reproducible experiment presets with expected event sequences and
  explanations for planning, middleware filtering, retries, approvals,
  delegation, memory and parallel tools.
- Add a guided inspection mode that highlights the next relevant event and
  explains the observed payload. Keep free exploration available.
- Add a configuration comparison before rebuilding an agent, and profile
  import/export validation with a preview of changes.
- Expand the scripted model to cover controlled failure, timeout, malformed
  structured output and cancellation cases. Keep live provider runs opt-in.
- Align the searchable in-app documentation with the repository guides and
  link each experiment to its relevant code and test.

**Acceptance** — Each new scenario has a deterministic test and an explanation
of expected behavior. A guided run works without provider credentials.

## 7. Optional advanced diagnostics

Evaluate these after measuring capture overhead and confirming user need.

- Add latency breakdowns and token/cost summaries when providers report the
  required usage data. Mark estimates and missing values explicitly.
- Explore SDK-supported instrumentation for nested agents and remote MCP
  boundaries. Cross-process tracing requires cooperation from the server.
- Offer trace capture presets with clear CPU, memory and disk limits. Keep
  Python line tracing opt-in and measure its overhead.
- Consider an authenticated multi-user deployment only if required. It needs
  access control, tenant isolation, credential management and a deployment
  threat model.

## Delivery and verification

1. Capture baseline tests and benchmarks, then ship the P0 event contract with
   compatibility tests.
2. Deliver graph responsiveness and full-screen usability in small changes.
   Run browser tests in light and dark themes at desktop and narrow widths.
3. Add structured inspection and state comparison after correlation is stable.
4. Add the standalone model catalog and direct playground, then connect agent
   profiles through a backward-compatible migration.
5. Introduce durable history behind an explicit retention policy and test
   restart, recovery and deletion.
6. Extend guided experiments and evaluate optional diagnostics based on
   measured gaps.

Run the Python test suite and frontend production build for every milestone.
Include scripted end-to-end tests for cancellation, interrupt/resume, streamed
messages, parallel tools and disconnected clients. Keep live provider and MCP
integration tests opt-in. Review docs and help text with each release.
