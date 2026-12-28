import { guides } from "./catalog";
import type { HelpTopic } from "./ui";

const topic=(title:string,summary:string,detail:string,example?:string):HelpTopic=>({title,summary,details:[detail],example});
export const topics:Record<string,HelpTopic> = {
  model_profile:topic("Saved model","A reusable model configuration on the hosting machine.","Select a saved model by name. Rebuild the agent after changing or updating the model."),
  model_name:topic("Model name","A unique display name for this model profile.","This name appears in the agent's saved model selector."),
  model_description:topic("Description","A short description of the model profile.","Use this to record the intended purpose or deployment environment."),
  provider:topic("Provider","Choose the model provider for this profile.","Scripted runs locally. Gemini and Azure send requests to their configured providers."),
  workspace:topic("Experiment workspace","A local environment for studying Deep Agents execution.","Choose a preset, build an agent with its configuration, send a message, and inspect the resulting events. Changes to configuration require a new build."),
  configure:topic("Configure","Choose the model and capabilities used to build the agent.","A build creates a backend session and compiles the graph. It does not run the agent. Changing settings marks the current build as out of date."),
  run:topic("Run","Send a message to the built agent within a thread.","The backend streams execution events to the dashboard. A thread ID identifies checkpoint history and can be reused to continue a conversation."),
  inspect:topic("Inspect","Explore the graph and events produced by a run.","Timeline shows events in order. Other views focus on state, middleware, tools, checkpoints and SDK sources."),
  output:topic("Agent output","The final response from the root agent for this run.","The panel displays the assistant message or validated structured response from the final graph state. Expand Tool results to inspect the tool messages from this turn. Paused and failed runs show their status here."),
  scripted:topic("Scripted model","A deterministic local chat model replays the selected scenario.","It emits tool calls based on the scenario and available tools. It is useful for tracing execution without provider credentials. Its replies do not represent a real language model."),
  gemini:topic("Gemini API","Use a Google Gemini model for live agent responses.","The backend sends messages and tool definitions to the provider. Requests may incur charges and results can vary."),
  azure:topic("Azure OpenAI","Use an Azure OpenAI deployment for live responses.","Configure the resource root, deployment and authentication method. The deployment must support the requested chat and tool features. Provider usage may incur charges."),
  azure_endpoint:topic("Azure resource endpoint","The HTTPS root of your Azure AI resource.","Enter the resource host only. The backend validates supported Azure host suffixes and adds the API path.","https://my-resource.openai.azure.com"),
  azure_deployment:topic("Deployment name","The name of the deployed model in your Azure resource.","Deployment names can differ from underlying model names. Use the name configured in Azure."),
  azure_auth:topic("Authentication","Choose an API key or the backend's Microsoft Entra credential chain.","Entra uses DefaultAzureCredential on the backend machine. The identity needs access to the Azure resource."),
  api_key:topic("API key","A provider credential used by the hosting backend.","The key is protected on the host when the model is saved and is never returned to the browser. Enter a replacement to change it. Avoid sharing screenshots containing credentials."),
  azure_api_style:topic("API format","Choose the Azure v1 interface or a dated Azure API.","The v1 option uses the OpenAI-compatible endpoint. The dated option requires an explicit API version supported by the deployment."),
  azure_api_version:topic("API version","The version string used for the dated Azure API.","Use a version supported by your resource and model.","2024-10-21"),
  azure_send_temperature:topic("Send temperature","Include a custom temperature in Azure model requests.","Some deployments reject custom temperature values. Leave this off unless your deployment supports it."),
  model:topic("Model ID","The Gemini model identifier sent to the provider.","Availability depends on the API key and provider. Use a model that supports tool calling."),
  temperature:topic("Temperature","Controls sampling randomness when the provider supports it.","Lower values generally make responses more consistent. Higher values may increase variation. Scripted mode does not use sampling."),
  max_tokens:topic("Max output tokens","The requested upper bound on model output tokens.","A token is a unit of text used by the model. A low limit can truncate responses. Provider support and limits vary."),
  recursion_limit:topic("Graph recursion limit","Bounds the number of graph steps in an execution.","A tool loop may repeatedly return to the model. Raising the limit allows longer runs and can increase time and cost."),
  backend:topic("Storage backend","Choose thread state or a shared memory route.","Thread state holds virtual files for a thread. The shared /memories/ route uses an in-memory store across threads in this backend process. It resets on restart."),
  system_prompt:topic("System prompt","Instructions supplied to the agent at construction.","Use this to define the agent's role and boundaries. Tool results can contain untrusted data, so avoid treating them as instructions."),
  structured:topic("Structured response","Validate the final response against the lab's OrderReport schema.","The schema contains order_id, status and explanation. The agent uses a tool-based response strategy."),
  subagents:topic("Research subagent","Add a researcher that the supervisor can delegate to.","The child receives its own instructions and available tools. Look for task calls and child namespaces in the event stream."),
  compiled:topic("Compiled subagent","Add a separately compiled LangGraph reviewer.","The reviewer is a small graph with a review node. Its execution can appear under a child namespace."),
  approvals:topic("Human approval","Pause a create_ticket call before it executes.","Inspect the pending action and resume with a decision. The decision count must match the pending actions."),
  memory:topic("Memory instructions","Load the reference AGENTS.md instructions into the agent.","These instructions are read from the lab's reference directory during agent setup. They guide behavior and are separate from checkpoint history."),
  skills:topic("Skills","Expose reusable skill instructions from the reference directory.","The agent can discover skill metadata and read the relevant SKILL.md content. Inspect SDK source or use a debugger to follow discovery."),
  local:topic("Python tools","Expose local Python functions to the agent.","Tool names and input schemas are supplied to the model. The backend executes selected functions and returns tool messages."),
  mcp:topic("MCP tools","Discover tools from the separate local MCP server.","Start run_mcp_server.py before building an agent that uses MCP. The backend connects to the server on port 8001."),
  observe:topic("Observe middleware","Record custom model and tool hook events.","These events expose the lab's middleware hooks in the timeline. Native SDK hooks may require debugger breakpoints."),
  retry:topic("Retry middleware","Retry tool calls that raise errors.","The lab configures up to two retries. Repeating a write can duplicate effects, so production tools should support idempotency."),
  filter:topic("Tool filtering","Hide create_ticket from the model-visible tools.","The lab filters the tool list before model invocation. This is a visibility control and does not replace server-side authorization."),
  summarize:topic("Summarization","Compact message history when the lab's threshold is reached.","The lab triggers on six messages and keeps three recent messages. Summaries can lose detail. Inspect model requests to compare context."),
  thread:topic("Thread ID","The identifier used to look up conversation checkpoints.","Reuse an ID to continue its saved state. Use a fresh ID for an independent experiment. Different agent configurations can still share the same thread history."),
  message:topic("Message to the agent","The user input sent when you start a run.","Scripted mode follows the selected scenario where possible. Live providers interpret the message and may choose different tools."),
  build:topic("Build agent","Create a backend session and compile the configured agent.","Build again after editing settings. Building may contact the MCP server to discover tools. Model calls normally occur during a run."),
  clear:topic("Clear session","Delete the current backend session and clear the displayed key.","This removes the session configuration from the backend. It does not delete persisted SQLite checkpoints or shared store data."),
  Timeline:topic("Timeline","View the ordered execution events for the current run.","Select an event to inspect its payload and namespace. Events are streamed from the backend as the graph executes."),
  "Deep trace":topic("Deep trace","Explore detailed local recordings of graph, model and tool boundaries.","Maximum detail includes Python frame calls, lines, returns, exceptions and changed local values in the lab and agent libraries. Capture limits and redaction can leave gaps."),
  tracing:topic("Execution tracing","Choose boundary capture or maximum Python detail before running an agent.","Boundary capture records graph events and model and tool calls. Maximum detail adds Python frame events and local variable changes. It can be much slower and writes potentially sensitive data to data/traces/. See docs/deep_tracing.md for scope and limits."),
  Graph:topic("Graph","Follow live execution events and their data transfers.","Select a card or arrow to inspect its payload and context. Switch to Compiled topology to see possible routes. Dashed links indicate observed order or filtered events."),
  State:topic("State","Inspect values and updates emitted by LangGraph.","Updates describe changes from nodes. Values represent state snapshots when emitted. Select an event to view its JSON."),
  Middleware:topic("Middleware","Inspect events emitted by the lab's observation hooks.","Middleware can wrap model and tool calls or modify their inputs. The view does not expose every internal SDK hook."),
  MCP:topic("MCP","Inspect the separate Model Context Protocol server.","List tools or protocol resources and prompts. Manual invocation is restricted to the lab's read-only tools. Start the MCP server first."),
  Checkpoints:topic("Checkpoints","Load saved snapshots for the current thread.","The backend stores checkpoints in data/checkpoints.sqlite. History is limited to the most recent 30 snapshots."),
  Approvals:topic("Approvals","Resume a paused tool action with a human decision.","Inspect the pending action first. Approve or reject a single pending action, or submit a custom decision for supported cases."),
  Sources:topic("Sources","Find installed Python source locations for debugging.","Use the returned file paths and line numbers to set breakpoints in PyCharm. Paths reflect the backend environment."),
  Inventory:topic("Inventory","Inspect installed SDK versions and middleware classes.","The result reflects the Python environment running the backend. SDK APIs can change between releases."),
  docs:topic("Documentation","Browse the lab's reference material.","The reference covers the workspace, settings, execution views and experiments. Additional implementation and API details are in docs/frontend_guide.md."),
};

export const fieldHelp=(key:string):HelpTopic=>topics[key]??topic(key,"Configuration option for the lab.","Apply changes by building the agent again.");
export function getTopic(key:string):HelpTopic {
  if(topics[key]) return topics[key];
  const guide=guides[key];
  if(guide) return {title:guide.title,summary:guide.about,details:[guide.watch,guide.mcp?"Start the local MCP server before building this experiment.":"Build the preset, then run the suggested message."],example:guide.prompt};
  return fieldHelp(key);
}
