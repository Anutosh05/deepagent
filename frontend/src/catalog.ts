export type Graph = {nodes: string[]; edges: {source: string; target: string; conditional: boolean}[]; mermaid: string;
  node_details?:Record<string,{implementation:string;name?:string|null;file?:string|null;line?:number}>};
export type EventRow = {seq: number; type: string; namespace?: string[]; data?: unknown; status?: string; [key: string]: unknown};
export type Config = {scenario: string; api_key: string; model_profile_id: string; model: string; mode: "scripted" | "gemini" | "azure"; azure_endpoint: string; azure_deployment: string; azure_api_style: "v1" | "dated"; azure_auth: "key" | "entra"; azure_api_version: string; azure_send_temperature: boolean; temperature: number; max_tokens: number; recursion_limit: number; system_prompt: string; tools: string[]; middleware: string[]; compiled: boolean; structured: boolean; subagents: boolean; approvals: boolean; memory: boolean; skills: boolean; backend: "state" | "store"};
export const initial: Config = {
  scenario:"basic", api_key:"", model_profile_id:"", model:"gemini-2.5-flash", mode:"scripted", temperature:0,
  azure_endpoint:"", azure_deployment:"", azure_api_style:"v1", azure_auth:"key", azure_api_version:"", azure_send_temperature:false,
  max_tokens:2048, recursion_limit:40, system_prompt:"You are a helpful order management assistant.",
  tools:["local"], middleware:["observe"], compiled:false, structured:false, subagents:false,
  approvals:false, memory:false, skills:false, backend:"state"
};
export type Guide = {title:string; group:string; about:string; prompt:string; watch:string; mcp?:boolean};
export const guides: Record<string, Guide> = {
  basic:{title:"Start an agent",group:"Start here",about:"See how a request enters and leaves the agent.",prompt:"Hello, introduce yourself.",watch:"Timeline shows model activity and the final response."},
  calculator:{title:"Call a tool",group:"Start here",about:"Follow a model asking a Python function to multiply numbers.",prompt:"Calculate 12 times 8.",watch:"Select the tool_request event, then inspect updates for the result 96."},
  parallel:{title:"Parallel tools",group:"Start here",about:"See two tool calls requested in one model response.",prompt:"Calculate 3 × 4 and 5 × 6.",watch:"Compare the two tool-call IDs and their results."},
  planning:{title:"Plan with todos",group:"Agent capabilities",about:"See the built-in todo tool update agent state.",prompt:"Plan a review of an order.",watch:"Open State and find the todos field."},
  files:{title:"Read and write files",group:"Agent capabilities",about:"Explore the agent's virtual files in its thread state.",prompt:"Write a note and read it back.",watch:"Look for write_file and read_file in the timeline."},
  memory:{title:"Load memory instructions",group:"Agent capabilities",about:"Load AGENTS.md instructions into the agent prompt.",prompt:"What instructions are available?",watch:"Use a breakpoint in the SDK memory middleware to inspect the loaded instructions."},
  skills:{title:"Discover skills",group:"Agent capabilities",about:"Load the order-review skill metadata.",prompt:"Review an order.",watch:"Inspect the skills middleware in PyCharm to see how skills are discovered."},
  store:{title:"Share stored files",group:"Agent capabilities",about:"Write and read a file through the shared in-memory store route.",prompt:"Store a shared note.",watch:"Inspect file tool calls and try another thread in the same backend process."},
  routing:{title:"Route backend paths",group:"Agent capabilities",about:"Route /memories/ to a store while other paths use thread state.",prompt:"Write a memory note.",watch:"Step into CompositeBackend to see how the path selects a backend."},
  large:{title:"Manage long context",group:"Agent capabilities",about:"Generate a large tool result and enable a low-threshold summarization middleware.",prompt:"Generate a large sample result.",watch:"Inspect the tool result and subsequent messages. Summarization needs enough messages to trigger."},
  structured:{title:"Return structured data",group:"Agent capabilities",about:"Validate a response against an OrderReport schema.",prompt:"Return a report for ORD-100.",watch:"Find structured_response in the final state."},
  compiled:{title:"Delegate to a graph",group:"Delegation",about:"Call a separately compiled LangGraph review node.",prompt:"Ask the reviewer to review a report.",watch:"Look for the task call and child graph namespace."},
  order:{title:"Look up an order",group:"MCP server",about:"Call an order tool over the local MCP protocol.",prompt:"Look up order ORD-100.",watch:"Set a breakpoint in backend/mcp/server.py at get_order.",mcp:true},
  knowledge:{title:"Search knowledge",group:"MCP server",about:"Search the sample knowledge base through MCP.",prompt:"Search the shipping policy.",watch:"Inspect search_documents arguments and result.",mcp:true},
  delegation:{title:"Delegate to a subagent",group:"Delegation",about:"Let the supervisor invoke a research subagent.",prompt:"Delegate a review of ORD-100.",watch:"Inspect task calls and child namespaces in Timeline.",mcp:true},
  approval:{title:"Approve a write",group:"MCP server",about:"Pause before creating a sample support ticket.",prompt:"Create a ticket to review the order.",watch:"After the interrupt, open Approvals and approve or reject.",mcp:true},
  retry:{title:"Retry a failure",group:"MCP server",about:"Try a tool that fails once with retry middleware enabled.",prompt:"Run the transient failure tool.",watch:"Inspect tool_request and error handling in the MCP server.",mcp:true},
  filter:{title:"Filter visible tools",group:"Advanced",about:"Hide the create_ticket tool from the model request.",prompt:"Look up order ORD-100.",watch:"Inspect model_request to see the filtered tool list.",mcp:true},
  full:{title:"Full pipeline",group:"Advanced",about:"Combine planning, MCP, files, delegation and approval.",prompt:"Review ORD-100 and create a ticket.",watch:"Follow the full timeline through the approval interrupt.",mcp:true}
};
export const groups = ["Start here","Agent capabilities","Delegation","MCP server","Advanced"];
export const controls = [
  ["structured","Structured response","Validate the final answer against an order report schema."],
  ["subagents","Research subagent","Allow delegation to a separate agent."],
  ["compiled","Compiled subagent","Add a small compiled LangGraph reviewer."],
  ["approvals","Human approval","Pause create_ticket until you decide."],
  ["memory","Memory instructions","Load AGENTS.md from the reference directory."],
  ["skills","Skills","Discover reusable SKILL.md instructions."]
] as const;
export const middlewareInfo: Record<string,string> = {
  observe:"Record custom model and tool hooks in Timeline.",
  retry:"Retry tools that raise errors.",
  filter:"Hide create_ticket from the model's tool list.",
  summarize:"Compact message history after a low message threshold."
};
export const tabs = ["Timeline","Deep trace","Graph","State","Middleware","MCP","Checkpoints","Approvals","Sources","Inventory"];
export const tabHelp: Record<string,string> = {
  "Deep trace":"Inspect recorded model and tool boundaries, graph data and optional Python frame events.",
  Timeline:"Every observed event in order. Select one to inspect its details.",
  Graph:"Follow observed information transfers live or inspect the compiled graph structure.",
  State:"Message and state updates emitted by LangGraph. Select an update to inspect it.",
  Middleware:"Hooks observed by the lab's custom middleware. SDK hooks can be inspected in PyCharm.",
  MCP:"Inspect the separate MCP server or call a read-only tool directly.",
  Checkpoints:"Load saved snapshots for the thread ID above.",
  Approvals:"Resume a paused action with a decision. The number of decisions must match the pending actions.",
  Sources:"Find installed Python source files and line numbers for breakpoints.",
  Inventory:"List middleware classes and package versions installed in the backend environment."
};
