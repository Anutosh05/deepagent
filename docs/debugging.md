# Debugging guide

1. Debug run_backend.py in PyCharm. Disable Debug just my code in Python debugger settings to step into installed packages.
2. Start run_mcp_server.py in a second PyCharm debug session for MCP scenarios.
3. Open the dashboard, save a session and run a scripted scenario.
4. Set breakpoints in backend/agents/factory.py, backend/models.py, backend/middleware/observe.py and backend/mcp/server.py.
5. Step into create_deep_agent, then LangChain create_agent and the LangGraph runtime. Use Sources and Middleware catalog to locate installed files.

## Suggested traces

| Scenario | Breakpoints | Inspect |
|---|---|---|
| calculator | ScriptedChatModel._generate, calculate | Tool-call ID and ToolMessage |
| planning | SDK todo tool | State before and after todo update |
| files | SDK filesystem middleware | Backend read/write and state |
| order | MCP client and get_order | Protocol boundary and result |
| delegation | SDK subagents middleware | Child input and namespace |
| approval | HumanInTheLoopMiddleware | Interrupt, decision and resumed state |
| retry | fail_once and retry middleware | Attempt count and error handling |

Use a fresh thread ID for independent experiments. Continue with the same ID to inspect checkpoint history. Approval decisions must correspond to each pending action. A resumed node may run again, so external writes need idempotency.

The dashboard shows graph events and instrumented custom middleware hooks. SDK hooks without instrumentation require debugger breakpoints. Stream events do not provide a complete call stack.

## Advanced CLI

Run from the project root using the project interpreter.

    python -m backend.debugging.advanced inventory
    python -m backend.debugging.advanced routing
    python -m backend.debugging.advanced compiled
    python -m backend.debugging.advanced structured
    python -m experiments.run_experiment calculator

The structured experiment prompts for a Gemini key and makes a paid API request. Other commands use scripted models.
