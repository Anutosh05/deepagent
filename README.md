# Deep Agents Internals Lab

A local Python and React workbench for studying Deep Agents, LangChain, LangGraph and MCP. Use scripted scenarios for repeatable debugging or enter a Gemini API key in the dashboard.

## Setup on Windows

Install Python 3.12 and Node.js with npm. Open the project in PyCharm Community.

    .\scripts\setup.ps1
    .\scripts\deploy_frontend.ps1

Select .venv\Scripts\python.exe as the PyCharm interpreter. Right-click run_backend.py and choose Debug. Open http://127.0.0.1:8000.

For MCP experiments, debug run_mcp_server.py in a second session. It listens on 127.0.0.1:8001. Save the dashboard configuration again after starting the server if discovery previously failed.

No environment file is required for normal use. Gemini credentials are held in memory for the configured session. Use Clear session to remove them. The browser retains the input until cleared or the page closes. This is a local development application and should not be exposed to the internet.

## Workflow

Choose a scripted scenario, enable the relevant features and save configuration. Run the prompt and inspect Timeline, Graph, State, Middleware, MCP, Checkpoints and Approvals. For delegation enable subagents. For approval enable approvals and MCP. For retry enable retry middleware and MCP.

The frontend deployment script builds static assets and copies them into backend/static. Re-run it after frontend changes and restart the backend if it started before the first build. For frontend development use npm run dev in frontend with the backend running.

## Tests

    .\.venv\Scripts\python.exe -m pytest -v

MCP tests are opt-in after starting the MCP server. Set LAB_MCP_TEST=1 in the test environment. Live Gemini tests require LAB_GEMINI_KEY and may incur charges. Ordinary tests use scripted responses.

## Debugging

See docs/debugging.md for source navigation, experiment breakpoints and advanced commands. The installed dependency versions determine the exact middleware stack. Use the inventory endpoint or CLI to inspect them.

## Limitations

The checkpoint database persists locally under data/. The shared store and session configurations live in memory and reset on restart. Traces are bounded in memory. The application is intended for one local user. MCP tools can write only to the sample business database. Shell execution is not enabled.
