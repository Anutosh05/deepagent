import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ReactFlow, Background, type Node, type Edge } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./style.css";

type Graph = {nodes: string[]; edges: {source: string; target: string; conditional: boolean}[]; mermaid: string};
type EventRow = {seq: number; type: string; namespace?: string[]; data?: unknown; status?: string; [key: string]: unknown};
type Config = {scenario: string; api_key: string; model: string; mode: "scripted" | "gemini"; temperature: number; max_tokens: number; recursion_limit: number; system_prompt: string; tools: string[]; middleware: string[]; compiled: boolean; structured: boolean; subagents: boolean; approvals: boolean; memory: boolean; skills: boolean; backend: "state" | "store"};
const initial: Config = {
  scenario:"basic", api_key:"", model:"gemini-2.5-flash", mode:"scripted", temperature:0,
  max_tokens:2048, recursion_limit:40, system_prompt:"You are a helpful order management assistant.",
  tools:["local"], middleware:["observe"], compiled:false, structured:false, subagents:false,
  approvals:false, memory:false, skills:false, backend:"state"
};
type Guide = {title:string; group:string; about:string; prompt:string; watch:string; mcp?:boolean};
const guides: Record<string, Guide> = {
  basic:{title:"1 · Start an agent",group:"Start here",about:"See how a request enters and leaves the agent.",prompt:"Hello, introduce yourself.",watch:"Timeline shows model activity and the final response."},
  calculator:{title:"2 · Call a tool",group:"Start here",about:"Follow a model asking a Python function to multiply numbers.",prompt:"Calculate 12 times 8.",watch:"Select the tool_request event, then inspect updates for the result 96."},
  parallel:{title:"3 · Parallel tools",group:"Start here",about:"See two tool calls requested in one model response.",prompt:"Calculate 3 × 4 and 5 × 6.",watch:"Compare the two tool-call IDs and their results."},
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
const groups = ["Start here","Agent capabilities","Delegation","MCP server","Advanced"];
const controls = [
  ["structured","Structured response","Validate the final answer against an order report schema."],
  ["subagents","Research subagent","Allow delegation to a separate agent."],
  ["compiled","Compiled subagent","Add a small compiled LangGraph reviewer."],
  ["approvals","Human approval","Pause create_ticket until you decide."],
  ["memory","Memory instructions","Load AGENTS.md from the reference directory."],
  ["skills","Skills","Discover reusable SKILL.md instructions."]
] as const;
const middlewareInfo: Record<string,string> = {
  observe:"Record custom model and tool hooks in Timeline.",
  retry:"Retry tools that raise errors.",
  filter:"Hide create_ticket from the model's tool list.",
  summarize:"Compact message history after a low message threshold."
};
const tabs = ["Timeline","Graph","State","Middleware","MCP","Checkpoints","Approvals","Sources","Inventory"];
const tabHelp: Record<string,string> = {
  Timeline:"Every observed event in order. Select one to inspect its details.",
  Graph:"The compiled graph structure. Edges describe possible routes.",
  State:"Message and state updates emitted by LangGraph. Select an update to inspect it.",
  Middleware:"Hooks observed by the lab's custom middleware. SDK hooks can be inspected in PyCharm.",
  MCP:"Inspect the separate MCP server or call a read-only tool directly.",
  Checkpoints:"Load saved snapshots for the thread ID above.",
  Approvals:"Resume a paused action with a decision. The number of decisions must match the pending actions.",
  Sources:"Find installed Python source files and line numbers for breakpoints.",
  Inventory:"List middleware classes and package versions installed in the backend environment."
};
async function api(path:string, body?:unknown, method="POST") {
  const r = await fetch("/api"+path,{method:body===undefined?"GET":method,
    headers:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
  const data = await r.json();
  if (!r.ok) throw new Error(typeof data.detail==="string"?data.detail:JSON.stringify(data.detail??data));
  return data;
}
function GraphView({graph}:{graph:Graph|null}) {
  if (!graph) return <p>Save a configuration to build the graph.</p>;
  const nodes:Node[] = graph.nodes.map((id,i)=>({id,data:{label:id},position:{x:(i%3)*210,y:Math.floor(i/3)*110}}));
  const edges:Edge[] = graph.edges.map((e,i)=>({id:String(i),source:e.source,target:e.target,label:e.conditional?"conditional":""}));
  return <div className="graph"><ReactFlow nodes={nodes} edges={edges} fitView><Background/></ReactFlow></div>;
}
function App() {
  const [config,setConfig] = useState(initial);
  const [presets,setPresets] = useState<Record<string,Partial<Config>>>({});
  const [sid,setSid] = useState("");
  const [graph,setGraph] = useState<Graph|null>(null);
  const [thread,setThread] = useState("lab-thread-1");
  const [prompt,setPrompt] = useState(guides.basic.prompt);
  const [events,setEvents] = useState<EventRow[]>([]);
  const [selected,setSelected] = useState<EventRow|null>(null);
  const [run,setRun] = useState("");
  const [busy,setBusy] = useState(false);
  const [saving,setSaving] = useState(false);
  const [notice,setNotice] = useState("");
  const [tab,setTab] = useState("Timeline");
  const [extra,setExtra] = useState<unknown>(null);
  const [decision,setDecision] = useState('{"type":"approve"}');
  const [mcpName,setMcpName] = useState("get_order");
  const [mcpArgs,setMcpArgs] = useState('{"order_id":"ORD-100"}');
  const [filter,setFilter] = useState("");
  const [dirty,setDirty] = useState(true);
  useEffect(()=>{api("/presets").then(setPresets).catch(e=>setNotice("Cannot reach backend: "+String(e)));},[]);
  const guide = guides[config.scenario] ?? guides.basic;
  function change<K extends keyof Config>(key:K,value:Config[K]) {
    setConfig(c=>({...c,[key]:value})); setDirty(true);
  }
  function choose(name:string) {
    if (!presets[name]) return;
    setConfig(c=>({...initial,...presets[name],api_key:c.api_key,mode:c.mode,model:c.model}));
    setPrompt((guides[name]??guides.basic).prompt);
    setDirty(true); setNotice("Experiment selected. Build the agent to apply these settings.");
    setEvents([]); setSelected(null); setGraph(null); setExtra(null);
  }
  async function save() {
    setSaving(true);
    try {
      const result = await api("/sessions",config);
      if (sid) await fetch("/api/sessions/"+sid,{method:"DELETE"});
      setSid(result.session_id); setGraph(result.graph); setDirty(false);
      setNotice(result.warnings.join(" ") || "Agent built successfully. Run the example below.");
      setTab("Timeline"); setEvents([]); setSelected(null);
      return true;
    } catch(e) {setNotice("Could not build agent: "+String(e)); return false;}
    finally {setSaving(false);}
  }
  function listen(id:string) {
    setRun(id); setEvents([]); setSelected(null); setBusy(true); setTab("Timeline");
    const stream = new EventSource("/api/runs/"+id+"/events");
    stream.onmessage = ev=>{
      const row:EventRow=JSON.parse(ev.data);
      setEvents(old=>[...old,row]);
      if (row.type==="end") {
        stream.close(); setBusy(false);
        setNotice(row.status==="interrupted"?"Paused for approval. Open Approvals to continue.":"Run "+(row.status||"complete")+". Explore the events below.");
      }
    };
    stream.onerror=()=>{stream.close();setBusy(false);setNotice("Stream disconnected. Check the backend console.");};
  }
  async function start() {
    try {
      if (dirty || !sid) {setNotice("Build the agent with the current settings first.");return;}
      const r=await api("/runs",{session_id:sid,thread_id:thread,message:prompt}); listen(r.run_id);
    } catch(e) {setNotice(String(e));}
  }
  async function resume(type?:string) {
    try {
      const d=type?{type}:JSON.parse(decision);
      const r=await api("/resume",{session_id:sid,thread_id:thread,decisions:[d]}); listen(r.run_id);
    } catch(e) {setNotice(String(e));}
  }
  async function inspect(path:string) {
    try {setExtra(await api(path));} catch(e) {setExtra(String(e));}
  }
  async function clear() {
    try {
      if (sid) await fetch("/api/sessions/"+sid,{method:"DELETE"});
      setSid(""); change("api_key",""); setGraph(null); setEvents([]); setSelected(null);
      setNotice("Session and credentials cleared.");
    } catch(e) {setNotice(String(e));}
  }
  return <main>
    <header><div><span className="eyebrow">INTERACTIVE LEARNING LAB</span><h1>Deep Agents Lab</h1>
      <p>Choose an experiment, run it, then explore what happened inside the agent.</p></div>
      <span className={"badge "+(!dirty&&sid?"ready":"")}>{!dirty&&sid?"Agent ready":"Setup needed"}</span></header>
    <div className="layout">
      <aside className="catalog"><h2>1. Choose an experiment</h2><p>Start with the first three. Each preset configures the agent for you.</p>
        {groups.map(group=><div className="group" key={group}><h3>{group}</h3>
          {Object.entries(guides).filter(([,g])=>g.group===group).map(([id,g])=>
            <button key={id} className={"preset "+(config.scenario===id?"chosen":"")} disabled={busy||!presets[id]} onClick={()=>choose(id)}>
              <strong>{g.title}</strong><span>{g.about}</span>{g.mcp&&<em>Requires MCP server</em>}
            </button>)}
        </div>)}
      </aside>
      <section>
        <article className="hero"><span className="eyebrow">CURRENT EXPERIMENT</span><h2>{guide.title}</h2>
          <p>{guide.about}</p><div className="hint"><strong>What to look for</strong><p>{guide.watch}</p></div>
          {guide.mcp&&<div className="warning">Start <code>run_mcp_server.py</code> in a second PyCharm debug session before building.</div>}
        </article>
        <article><h2>2. Choose a model</h2><p>Scripted mode makes predictable tool calls for learning. Gemini lets the model decide what to do and uses your API quota.</p>
          <div className="choices">{(["scripted","gemini"] as const).map(m=><button key={m} disabled={busy} className={config.mode===m?"chosen":"secondary"} onClick={()=>change("mode",m)}>{m==="scripted"?"Scripted · recommended":"Gemini API"}</button>)}</div>
          {config.mode==="gemini"&&<div className="fields"><label>Gemini API key <small>Kept in memory for this session.</small><input type="password" autoComplete="off" value={config.api_key} onChange={e=>change("api_key",e.target.value)}/></label>
          <label>Model ID <small>Use a model available to your key.</small><input value={config.model} onChange={e=>change("model",e.target.value)}/></label></div>}
          <details><summary>Advanced settings · full control</summary>
            <p>Change these to explore the harness. Build again after changing settings.</p>
            <div className="fields"><label>Temperature <small>Response randomness for Gemini.</small><input type="number" min="0" max="2" step=".1" value={config.temperature} onChange={e=>change("temperature",Number(e.target.value))}/></label>
            <label>Max output tokens <small>Upper limit for a model response.</small><input type="number" min="128" max="32768" value={config.max_tokens} onChange={e=>change("max_tokens",Number(e.target.value))}/></label>
            <label>Graph recursion limit <small>Maximum graph steps before stopping.</small><input type="number" min="5" max="200" value={config.recursion_limit} onChange={e=>change("recursion_limit",Number(e.target.value))}/></label>
            <label>Storage backend <small>Thread state or state with a shared /memories/ route.</small><select value={config.backend} onChange={e=>change("backend",e.target.value as Config["backend"])}><option value="state">Thread state</option><option value="store">State + shared store</option></select></label></div>
            <label>System prompt <small>Instructions passed to the agent.</small><textarea value={config.system_prompt} onChange={e=>change("system_prompt",e.target.value)}/></label>
            <h3>Agent capabilities</h3><div className="checks">{controls.map(([key,title,desc])=><label className="check" key={key}><input type="checkbox" checked={config[key]} onChange={e=>change(key,e.target.checked)}/><span><strong>{title}</strong><small>{desc}</small></span></label>)}</div>
            <h3>Tool sources</h3>{(["local","mcp"] as const).map(k=><label className="check" key={k}><input type="checkbox" checked={config.tools.includes(k)} onChange={e=>change("tools",e.target.checked?[...config.tools,k]:config.tools.filter(x=>x!==k))}/><span><strong>{k==="local"?"Python tools":"MCP tools"}</strong><small>{k==="local"?"Functions inside the backend.":"Tools on the server at port 8001."}</small></span></label>)}
            <h3>Middleware</h3>{Object.entries(middlewareInfo).map(([k,d])=><label className="check" key={k}><input type="checkbox" checked={config.middleware.includes(k)} onChange={e=>change("middleware",e.target.checked?[...config.middleware,k]:config.middleware.filter(x=>x!==k))}/><span><strong>{k}</strong><small>{d}</small></span></label>)}
          </details>
          <div className="actions"><button disabled={busy||saving} onClick={save}>{saving?"Building…":"Build agent"}</button><button className="secondary" disabled={busy||saving} onClick={clear}>Clear session</button></div>
        </article>
        <article><h2>3. Run the example</h2><p>A thread ID groups messages and checkpoints. Use a new ID for an independent run.</p>
          <label>Thread ID<input value={thread} disabled={busy} onChange={e=>setThread(e.target.value)}/></label>
          <label>Message to the agent<textarea value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
          <small>Scripted mode follows the preset's tool sequence. Gemini responds to your message.</small>
          <div className="actions"><button disabled={!sid||dirty||busy||saving} onClick={start}>Run agent</button>
          <button className="secondary" disabled={!busy} onClick={()=>api("/runs/"+run+"/cancel",{}).catch(e=>setNotice(String(e)))}>Cancel run</button></div>
          {dirty&&<small>Build the agent after changing settings.</small>}
          <div className="status" role="status">{notice||"Choose an experiment and build the agent to begin."}</div>
        </article>
        <article><h2>4. Explore the execution</h2><p>Use Timeline first. The other views explain specific parts of the run.</p>
          <nav>{tabs.map(t=><button key={t} className={tab===t?"chosen":"secondary"} onClick={()=>{setTab(t);setExtra(null);setSelected(null);setFilter("");}}>{t}</button>)}</nav>
          <div className="hint"><strong>{tab}</strong><p>{tabHelp[tab]}</p></div>
          {tab==="Graph"&&<GraphView graph={graph}/>}
          {["Timeline","State","Middleware"].includes(tab)&&<>
            <label>Filter events<input placeholder="For example: tool or updates" value={filter} onChange={e=>setFilter(e.target.value)}/></label>
            <div className="split"><div className="events">
              {events.filter(e=>e.type.includes(filter)&&(tab==="Timeline"||(tab==="State"?["values","updates"].includes(e.type):["before_model","after_model","model_request","tool_request","tool_finished"].includes(e.type)))).map(e=>
              <button className={"event "+(selected?.seq===e.seq?"chosen":"")} key={e.seq} onClick={()=>setSelected(e)}><strong>{e.seq} · {e.type}</strong><small>{e.namespace?.join(" / ")}</small></button>)}
              {!events.length&&<p>Run an agent to see events here.</p>}</div>
              <div><small>EVENT DETAILS</small><pre>{selected?JSON.stringify(selected,null,2):"Select an event on the left."}</pre></div></div></>}
          {tab==="MCP"&&<><div className="actions"><button onClick={()=>inspect("/mcp/tools")}>List tools</button><button className="secondary" onClick={()=>inspect("/mcp/protocol")}>List resources & prompts</button></div>
            <label>Read-only tool name<input value={mcpName} onChange={e=>setMcpName(e.target.value)}/></label><label>Arguments as JSON<input value={mcpArgs} onChange={e=>setMcpArgs(e.target.value)}/></label>
            <button onClick={async()=>{try{setExtra(await api("/mcp/invoke",{name:mcpName,arguments:JSON.parse(mcpArgs)}));}catch(e){setExtra(String(e));}}}>Call tool</button></>}
          {tab==="Checkpoints"&&<button onClick={()=>inspect("/threads/"+encodeURIComponent(thread)+"/history")}>Load thread history</button>}
          {tab==="Sources"&&<button onClick={()=>inspect("/sources")}>Find source locations</button>}
          {tab==="Inventory"&&<button onClick={()=>inspect("/inventory")}>Inspect installed SDK</button>}
          {tab==="Approvals"&&<><p>Check the pending action in the last state update before choosing a decision.</p>
            <div className="actions"><button disabled={!sid||dirty||busy} onClick={()=>resume("approve")}>Approve</button>
            <button className="secondary" disabled={!sid||dirty||busy} onClick={()=>resume("reject")}>Reject</button></div>
            <details><summary>Custom decision JSON</summary><label>Decision<input value={decision} onChange={e=>setDecision(e.target.value)}/></label><button disabled={!sid||dirty||busy} onClick={()=>resume()}>Submit decision</button></details></>}
          {extra!==null&&<pre>{JSON.stringify(extra,null,2)}</pre>}
        </article>
      </section>
    </div>
  </main>;
}
createRoot(document.getElementById("root")!).render(<App/>);
