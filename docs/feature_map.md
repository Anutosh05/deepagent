# Feature map

Use a fresh thread for each scenario. Select the scripted scenario and enable the listed settings, or use the CLI presets.

| Feature | Scenario / setting | Observe |
|---|---|---|
| Model loop | basic, calculator | Model and tool messages |
| Multiple calls | parallel | Separate tool IDs in one model response |
| Planning | planning | write_todos state |
| Filesystem | files | write_file then read_file |
| Context | large + summarize middleware | Low-threshold history compaction |
| MCP | order, knowledge | Tool schema and network calls |
| Delegation | delegation + subagents | task and child namespace |
| Compiled graph | compiled + compiled subagent | Nested graph execution |
| Approval | approval + approvals | Interrupt and resume |
| Retry | retry + retry middleware | Simulated transient error |
| Filtering | filter middleware | Model-visible tools |
| Memory | memory | AGENTS.md injection |
| Skills | skills | Skill metadata and file access |
| Store routing | store + store backend | /memories/ route |
| Structured output | structured | OrderReport validation |
| Checkpoints | Any repeated thread | State history and SQLite |
| Streaming | Any dashboard run | Native updates and messages |

Some capabilities depend on model behavior. Scripted scenarios force selected tool calls, and may stop if a required tool is disabled. Use the installed SDK inventory for version-specific features. Provider caching, remote async subagents and sandbox execution require separate provider or infrastructure configuration and are not enabled by this lab.

## Source study

Inspect create_deep_agent during construction, then follow create_agent into LangGraph. Set breakpoints in the SDK middleware module named by the Inventory screen. Custom observation events cover the lab middleware only. Native stream events show graph activity and do not include every internal hook.

## Exercises

1. Run calculator and inspect the tool call ID in the following ToolMessage.
2. Run parallel and compare call IDs and tool completion order.
3. Run approval with the MCP server started. Reject once, then use a fresh thread and approve.
4. Run files twice with different thread IDs and inspect the state backend.
5. Run large and inspect model input before and after compaction.
6. Enable filter and compare model_request tool names.
7. Restart the backend and inspect the saved checkpoint history.
