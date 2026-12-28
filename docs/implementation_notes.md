# Implementation and verification notes

## Ownership

The lab uses the installed Deep Agents SDK. The agent factory selects tools, backends and middleware. LangChain creates the agent loop. LangGraph executes and checkpoints it.

The local MCP server owns its sample database. The client discovers tools and calls the server over streamable HTTP. The manual MCP tester permits read operations only.

## Runtime boundaries

The UI sends configuration to the backend. Model credentials are protected on
the hosting machine and are never returned to the browser. Windows uses DPAPI
under the backend account. The server accepts private-network hosts and checks
browser origins. The dashboard has no login, so restrict network access.

SQLite stores graph checkpoints. The store backend uses an in-memory store, which resets with the backend. The reference backend writes under data/reference. Do not use real sensitive records in this lab.

The dashboard's event timeline includes native graph events and custom middleware observations. It cannot automatically show the complete internal call stack. Use PyCharm breakpoints for that.

## Debugger setup

Run run_backend.py with Debug. Run run_mcp_server.py with Debug in another session for MCP scenarios. Disable Debug just my code to step into installed packages. Avoid enabling Uvicorn reload or multiple workers while stepping through code.

## Recovery

A checkpoint may survive a restart. Recreate the session with compatible graph configuration and reuse the thread ID. A checkpoint does not guarantee exactly-once external writes. The sample ticket tool uses a unique request ID for deduplication.

## Verification

Run pytest from the project interpreter. The MCP and live Gemini tests are opt-in. Install dependencies before running the tests. Frontend deployment builds into a staging directory before replacing the static deployment.
