# Deep Agents Internals Lab

A local Python and React workbench for studying Deep Agents, LangChain,
LangGraph and MCP with scripted, Gemini and Azure OpenAI models.

## First-time setup on another Windows machine

Install Python 3.12, Node.js LTS (including npm), and Git. Open CMD and
verify the tools are available.

    py -3.12 --version
    node --version
    npm --version
    git --version

Clone the repository and enter the project folder.

    git clone https://github.com/Anutosh05/deepagent.git
    cd deepagent

Create a fresh virtual environment and install the Python dependencies.
The virtual environment is generated on each machine.

    py -3.12 -m venv .venv
    .venv\Scripts\python.exe -m pip install -r requirements.txt

Build the React dashboard and copy it into the backend's static directory.

    powershell -ExecutionPolicy Bypass -File scripts\deploy_frontend.ps1

Start the backend from the project folder.

    .venv\Scripts\python.exe run_backend.py

Open http://127.0.0.1:8000 in your browser. For MCP experiments, open a
second CMD window in the same project folder and run

    .venv\Scripts\python.exe run_mcp_server.py

In PyCharm Community, select `.venv\Scripts\python.exe` as the interpreter
and debug `run_backend.py`. Debug `run_mcp_server.py` separately when needed.

Choose Scripted mode for free local experiments. For Azure OpenAI, select it
in the dashboard and enter your resource endpoint, deployment name and API
key, or use Microsoft Entra ID. See [Azure setup](docs/azure_openai.md).

In **Configure**, save named agent profiles to retain descriptions and settings
across restarts and Git pulls. Profiles live in the ignored local `data/` folder.
Use JSON export and import to transfer them between machines. API keys are never
included in saved profiles.

## Subsequent runs

Start the backend with the command above. Rebuild the frontend after changing
React source using the deployment script. Reinstall requirements when Python
dependencies change. API keys and local virtual environments should remain
outside Git.

No environment file is required for normal use. Use Clear session to remove
credentials. This local development application should not be exposed to the
internet.

## Workflow

For planned improvements and acceptance criteria, see the
[Improvement roadmap](docs/improvement_roadmap.md).

See the [Frontend guide](docs/frontend_guide.md) for the workspace layout,
contextual help, settings, inspector views, API routes and troubleshooting.
The dashboard also includes a searchable Documentation view.

For detailed runtime inspection, see [Deep execution tracing](docs/deep_tracing.md).
The Run view contains capture settings and Inspect → Deep trace displays recordings.

For Azure OpenAI setup, see [Azure OpenAI setup](docs/azure_openai.md).

Choose a scripted scenario, enable the relevant features and save configuration. Run the prompt and inspect Timeline, Graph, State, Middleware, MCP, Checkpoints and Approvals. For delegation enable subagents. For approval enable approvals and MCP. For retry enable retry middleware and MCP.

The frontend deployment script builds static assets and copies them into backend/static. Re-run it after frontend changes and restart the backend if it started before the first build. For frontend development use npm run dev in frontend with the backend running.

## Tests

    .\.venv\Scripts\python.exe -m pytest -v

MCP tests are opt-in after starting the MCP server. Set LAB_MCP_TEST=1 in the test environment. Live Gemini tests require LAB_GEMINI_KEY and may incur charges. Ordinary tests use scripted responses.

## Debugging

See docs/debugging.md for source navigation, experiment breakpoints and advanced commands. The installed dependency versions determine the exact middleware stack. Use the inventory endpoint or CLI to inspect them.

## Limitations

The checkpoint database and completed run history persist locally under data/.
The shared store and active session configurations live in memory and reset on
restart. Run history has no automatic retention limit and may contain prompts
and output. The application is intended for one local user. MCP tools can write
only to the sample business database. Shell execution is not enabled.
