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

The backend binds to all IPv4 interfaces on the PC running it. At startup it
prints the hosting PC's detected addresses. Open the appropriate
`http://HOSTING_PC_IPV4:7986` from another device on the same trusted network.
Use `ipconfig` on the hosting PC to identify the active adapter if several
addresses appear. The dashboard uses the address it was opened on for API calls.
If Windows Firewall blocks access, allow inbound TCP 7986 on the
Private profile from the local subnet using an administrator PowerShell window.

~~~powershell
New-NetFirewallRule -DisplayName "Deep Agents Lab 7986" -Direction Inbound -Protocol TCP -LocalPort 7986 -Profile Private -RemoteAddress LocalSubnet -Action Allow
~~~

The backend listens on all IPv4 interfaces. The dashboard has no login and
exposes runs, prompts, settings and execution controls to anyone who can reach
it. Use only on a trusted LAN and do not forward the port to the internet.
If a trusted NAT setup presents a different IP, set `LAB_ALLOWED_HOST_IPS` to
that IP before starting the backend. Separate multiple IPs with commas.
For MCP experiments, open a
second CMD window in the same project folder and run

    .venv\Scripts\python.exe run_mcp_server.py

In PyCharm Community, select `.venv\Scripts\python.exe` as the interpreter
and debug `run_backend.py`. Debug `run_mcp_server.py` separately when needed.

Use **Add model** in the top bar to create and test a model in a separate
window. Choose the saved model by name in Configure. Scripted local mode is
available for free experiments. See [Model library](docs/model_library.md) and
[Azure setup](docs/azure_openai.md).

In **Configure**, save named agent profiles to retain descriptions and settings
across restarts and Git pulls. Profiles live in the ignored local `data/` folder.
Use JSON export and import to transfer agent definitions between machines.
Model credentials stay on the hosting machine and must be configured on the
destination host separately.

## Subsequent runs

To update the hosting PC, stop the running backend with Ctrl+C. From the
project folder in CMD, pull the latest changes, install dependencies, rebuild
the dashboard and start the backend.

~~~cmd
git pull
.venv\Scripts\python.exe -m pip install -r requirements.txt
powershell -ExecutionPolicy Bypass -File scripts\deploy_frontend.ps1
.venv\Scripts\python.exe run_backend.py
~~~

For a normal restart without code changes, run only
`.venv\Scripts\python.exe run_backend.py`. The frontend deployment script
rebuilds the static dashboard after React changes. Keep API keys and the local
virtual environment outside Git.

No environment file is required for normal use. Clear session removes the
runtime session. Manage saved credentials through Add model. This application
has no login and should not be exposed to the internet.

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
