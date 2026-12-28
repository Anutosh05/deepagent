import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@xyflow/react/dist/style.css";
import { GraphExplorer } from "./GraphExplorer";
import { ExecutionGraph } from "./ExecutionGraph";
import { ContextView, type EventContext } from "./TraceContext";
import "./style.css";
import "./dark.css";
import { type Graph, type EventRow, type Config, initial, guides, groups, controls, middlewareInfo, tabs, tabHelp } from "./catalog";
import { Icon, Info, InfoDialog, Field, type HelpTopic } from "./ui";
import { fieldHelp, getTopic } from "./help";
import { Documentation, experimentTopic } from "./Documentation";
import { TraceSettings, TraceInspector, defaultTrace, type TraceOptions } from "./TraceInspector";
import { AgentProfiles, type AgentProfile } from "./AgentProfiles";
import { ModelLibrary } from "./ModelLibrary";

async function api(path:string, body?:unknown, method="POST") {
  const r = await fetch("/api"+path,{method:body===undefined?"GET":method,
    headers:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
  const data = await r.json();
  if (!r.ok) throw new Error(typeof data.detail==="string"?data.detail:JSON.stringify(data.detail??data));
  return data;
}
type Theme = "light"|"dark";
type RunResult = {status:string; answer:unknown; structured:unknown; tools:{name:string|null; content:unknown}[]; error:string|null;
  flow_capture?:{complete:boolean;dropped:number}};
type HistoryItem = {id:string;thread_id:string;status:string;finished_at:string};
function RunHistory({onOpen,busy}:{onOpen:(run:HistoryItem)=>void;busy:boolean}) {
  const [items,setItems]=useState<HistoryItem[]>([]);
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState<string[]>([]);
  const [comparison,setComparison]=useState<unknown[]>([]);
  const refresh=()=>api("/run-history").then(setItems).catch(e=>setError(String(e)));
  useEffect(()=>{void refresh();},[]);
  return <section className="panel">
    <div className="heading-line"><h2>Run history</h2><button className="outline-button" onClick={()=>void refresh()}>Refresh</button></div>
    <p className="muted">Open a saved execution graph and result. Deleting a run leaves checkpoints unchanged.</p>
    <input aria-label="Search run history" placeholder="Search thread, status or run ID" value={query} onChange={e=>setQuery(e.target.value)}/>
    <button className="outline-button" disabled={selected.length!==2} onClick={async()=>{try {
      setComparison(await Promise.all(selected.map(id=>api("/run-history/"+id))));
    }catch(e){setError(String(e));}}}>Compare selected runs</button>
    {error&&<p role="alert">{error}</p>}
    <div className="event-list">{items.filter(r=>[r.id,r.thread_id,r.status].join(" ").toLowerCase().includes(query.toLowerCase())).map(r=>
      <div className="event-row" key={r.id}><label><input type="checkbox" aria-label={"Select run "+r.id}
        checked={selected.includes(r.id)} disabled={!selected.includes(r.id)&&selected.length>=2}
        onChange={()=>setSelected(old=>old.includes(r.id)?old.filter(id=>id!==r.id):[...old,r.id])}/> Compare</label>
        <button className="text-button" disabled={busy} onClick={()=>onOpen(r)}>
        <strong>{r.thread_id}</strong> · {r.status} · {new Date(r.finished_at).toLocaleString()} · {r.id.slice(0,8)}</button>
        <a href={"/api/run-history/"+r.id+"/download"} download>Export JSON</a>
        <button className="text-button" onClick={async()=>{if(!window.confirm("Delete this saved run?"))return;try{
          await api("/run-history/"+r.id,{},"DELETE");setSelected(old=>old.filter(id=>id!==r.id));setComparison([]);await refresh();
        }catch(e){setError(String(e));}}}>Delete</button></div>)}</div>
    {!items.length&&<p className="muted">No saved runs yet.</p>}
    {comparison.length===2&&<div className="field-grid">{comparison.map((row,i)=><div key={selected[i]}>
      <strong>Run {i+1}</strong><pre className="result-json">{JSON.stringify(row,null,2)}</pre></div>)}</div>}
  </section>;
}
function ResultPanel({result,busy,run,onHelp}:{result:RunResult|null; busy:boolean; run:string; onHelp:(t:HelpTopic)=>void}) {
  const content = (value:unknown) => typeof value==="string" ? value : JSON.stringify(value,null,2);
  return <section className="panel run-result" aria-live="polite">
    <div className="heading-line"><h2>Agent output</h2><Info topic={getTopic("output")} onOpen={onHelp}/></div>
    {!run ? <p className="muted">Run an agent to see its output here.</p> : busy && !result ? <p className="muted">Agent is running. The final answer will appear here.</p> : result ? <>
      <p className="result-status">Status · {result.status}</p>
      {result.status==="interrupted" && <p>Waiting for approval. Open Approvals to continue.</p>}
      {result.error && <p role="alert">Run failed: {result.error}</p>}
      {result.flow_capture&&!result.flow_capture.complete&&<p role="alert">Graph capture reached its limit. {result.flow_capture.dropped} events were omitted.</p>}
      {result.answer!=null && <div className="answer-text">{content(result.answer)}</div>}
      {result.structured!=null && <pre className="result-json">{content(result.structured)}</pre>}
      {result.status==="finished" && result.answer==null && result.structured==null && <p>No final assistant message was returned. Review the timeline and any tool results below.</p>}
      {!!result.tools?.length && <details className="result-tools"><summary>Tool results ({result.tools.length})</summary>
        {result.tools.map((tool,i)=><div key={i}><strong>{tool.name||"Tool"}</strong><pre className="result-json">{content(tool.content)}</pre></div>)}
      </details>}
    </> : <p className="muted">Output is currently unavailable. Check the timeline or backend status.</p>}
  </section>;
}
function readTheme():Theme {
  try { return localStorage.getItem("deep-agents-theme")==="dark"?"dark":"light"; }
  catch { return "light"; }
}
function App() {
  const [theme,setTheme] = useState<Theme>(readTheme);
  useLayoutEffect(()=>{
    document.documentElement.dataset.theme=theme;
    try { localStorage.setItem("deep-agents-theme",theme); } catch { /* Storage may be unavailable. */ }
  },[theme]);
  useEffect(()=>{
    const sync=(event:StorageEvent)=>{
      if(event.key==="deep-agents-theme"||event.key===null) setTheme(readTheme());
    };
    window.addEventListener("storage",sync);
    return ()=>window.removeEventListener("storage",sync);
  },[]);
  const [config,setConfig] = useState(initial);
  const [profiles,setProfiles] = useState<AgentProfile[]>([]);
  const [profileId,setProfileId] = useState("");
  const [profileName,setProfileName] = useState("");
  const [profileDescription,setProfileDescription] = useState("");
  const [profileBusy,setProfileBusy] = useState(false);
  const [presets,setPresets] = useState<Record<string,Partial<Config>>>({});
  const [sid,setSid] = useState("");
  const [graph,setGraph] = useState<Graph|null>(null);
  const [thread,setThread] = useState("lab-thread-1");
  const [prompt,setPrompt] = useState(guides.basic.prompt);
  const [events,setEvents] = useState<EventRow[]>([]);
  const [selected,setSelected] = useState<EventRow|null>(null);
  const [run,setRun] = useState("");
  const [result,setResult] = useState<RunResult|null>(null);
  const streamRef = useRef<EventSource|null>(null);
  const flushTimer = useRef<ReturnType<typeof setTimeout>|null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>|null>(null);
  useEffect(()=>()=>{
    streamRef.current?.close();
    if(flushTimer.current) clearTimeout(flushTimer.current);
    if(timerRef.current) clearTimeout(timerRef.current);
  },[]);
  const [traceRun,setTraceRun] = useState("");
  const [trace,setTrace] = useState<TraceOptions>(defaultTrace);
  const [busy,setBusy] = useState(false);
  const [saving,setSaving] = useState(false);
  const [notice,setNotice] = useState("");
  const [tab,setTab] = useState("Timeline");
  const [graphView,setGraphView] = useState<"live"|"compiled">("live");
  const [extra,setExtra] = useState<unknown>(null);
  const [decision,setDecision] = useState('{"type":"approve"}');
  const [mcpName,setMcpName] = useState("get_order");
  const [mcpArgs,setMcpArgs] = useState('{"order_id":"ORD-100"}');
  const [filter,setFilter] = useState("");
  const [dirty,setDirty] = useState(true);
  const [view,setView] = useState<"Configure"|"Models"|"Run"|"History"|"Inspect"|"Docs">("Configure");
  const [help,setHelp] = useState<HelpTopic|null>(null);
  const [search,setSearch] = useState("");
  const [collapsed,setCollapsed] = useState<string[]>(groups.slice(1));
  const [mobileCatalog,setMobileCatalog] = useState(false);
  const [sidebarCollapsed,setSidebarCollapsed] = useState(()=>{
    try {return localStorage.getItem("deep-agents-sidebar-collapsed")==="true";} catch {return false;}
  });
  useEffect(()=>{
    try {localStorage.setItem("deep-agents-sidebar-collapsed",String(sidebarCollapsed));} catch { /* Optional preference. */ }
  },[sidebarCollapsed]);
  useEffect(()=>{api("/presets").then(setPresets).catch(e=>setNotice("Cannot reach backend: "+String(e)));},[]);
  useEffect(()=>{api("/agent-profiles").then((rows:AgentProfile[])=>{
    setProfiles(rows);
    try {
      const last=localStorage.getItem("deep-agents-profile");
      const profile=rows.find(p=>p.id===last);
      if(profile) loadProfile(profile);
    } catch { /* Browser storage may be unavailable. */ }
  }).catch(e=>setNotice("Cannot load saved profiles. Restart the backend to enable profile storage. "+String(e)));},[]);
  const safeConfig=()=>Object.fromEntries(Object.entries(config).filter(([key])=>key!=="api_key"));
  function rememberProfile(id:string) {
    try {if(id)localStorage.setItem("deep-agents-profile",id);else localStorage.removeItem("deep-agents-profile");} catch { /* Optional preference. */ }
  }
  function newProfile() {setProfileId("");setProfileName("");setProfileDescription("");rememberProfile("");}
  function loadProfile(p:AgentProfile) {
    rememberProfile(p.id);
    setProfileId(p.id);setProfileName(p.name);setProfileDescription(p.description);
    setConfig({...initial,...p.config,api_key:""});setDirty(true);setGraph(null);
    setEvents([]);setSelected(null);setRun("");setTraceRun("");setResult(null);
    setPrompt((guides[p.config.scenario??"basic"]??guides.basic).prompt);
    setView("Configure");setNotice("Profile loaded. Enter a provider key if needed, then build the agent.");
  }
  async function persistProfile() {
    const payload={name:profileName.trim(),description:profileDescription,config:safeConfig()};
    const p:AgentProfile=profileId?await api("/agent-profiles/"+profileId,payload,"PUT"):await api("/agent-profiles",payload);
    setProfiles(old=>[...old.filter(x=>x.id!==p.id),p].sort((a,b)=>a.name.localeCompare(b.name)));
    setProfileId(p.id);setProfileName(p.name);rememberProfile(p.id);
  }
  async function saveProfile() {
    setProfileBusy(true);
    try {await persistProfile();setNotice("Agent profile saved locally.");}
    catch(e){setNotice("Could not save profile: "+String(e));}
    finally {setProfileBusy(false);}
  }
  async function deleteProfile() {
    if(!profileId||!window.confirm("Delete this saved agent profile?")) return;
    setProfileBusy(true);
    try {await api("/agent-profiles/"+profileId,{},"DELETE");setProfiles(p=>p.filter(x=>x.id!==profileId));newProfile();setNotice("Saved profile deleted.");}
    catch(e){setNotice(String(e));} finally {setProfileBusy(false);}
  }
  function exportProfile() {
    const p=profiles.find(x=>x.id===profileId); if(!p) return;
    const {name,description,config:stored}=p;
    const {api_key: _key,...clean}=stored;
    const url=URL.createObjectURL(new Blob([JSON.stringify({name,description,config:clean},null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="agent-profile-"+p.id+".json";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function importProfile(file:File) {
    setProfileBusy(true);
    try {
      const data=JSON.parse(await file.text());
      if(!data||typeof data!=="object"||!data.config||typeof data.config!=="object") throw new Error("Invalid profile JSON");
      const {api_key: _key,...clean}=data.config;
      const p:AgentProfile=await api("/agent-profiles",{name:data.name,description:data.description??"",config:clean});
      setProfiles(old=>[...old,p].sort((a,b)=>a.name.localeCompare(b.name)));loadProfile(p);
      setNotice("Agent profile imported and saved locally.");
    } catch(e){setNotice("Could not import profile: "+String(e));} finally {setProfileBusy(false);}
  }
  const guide = guides[config.scenario] ?? guides.basic;
  function change<K extends keyof Config>(key:K,value:Config[K]) {
    setConfig(c=>({...c,[key]:value})); setDirty(true);
  }
  function choose(name:string) {
    if (!presets[name]) return;
    newProfile();
    setConfig(c=>({...initial,...presets[name],api_key:c.api_key,mode:c.mode,model:c.model,
      azure_endpoint:c.azure_endpoint,azure_deployment:c.azure_deployment,azure_api_style:c.azure_api_style,azure_auth:c.azure_auth,
      azure_api_version:c.azure_api_version,azure_send_temperature:c.azure_send_temperature}));
    setPrompt((guides[name]??guides.basic).prompt);
    setDirty(true); setNotice("Experiment selected. Build the agent to apply these settings.");
    setEvents([]); setSelected(null); setGraph(null); setExtra(null);
    setRun(""); setTraceRun(""); setResult(null);
    setView("Configure");
    setCollapsed(c=>c.filter(g=>g!==guides[name]?.group));
    setMobileCatalog(false);
    setSearch("");
  }
  async function save() {
    setSaving(true);
    try {
      const result = await api("/sessions",config);
      if (sid) await fetch("/api/sessions/"+sid,{method:"DELETE"});
      setSid(result.session_id); setGraph(result.graph); setDirty(false);
      setNotice(result.warnings.join(" ") || "Agent built successfully. Run the example below.");
      setTab("Timeline"); setEvents([]); setSelected(null);
      setRun(""); setTraceRun(""); setResult(null);
      setView("Run");
      if(profileName.trim()) {
        try {await persistProfile();setNotice(["Agent built and profile saved locally.",...result.warnings].join(" "));}
        catch(e){setNotice("Agent built, but profile could not be saved: "+String(e));}
      }
      return true;
    } catch(e) {setNotice("Could not build agent: "+String(e)); return false;}
    finally {setSaving(false);}
  }
  function listen(id:string) {
    streamRef.current?.close();
    if(flushTimer.current) clearTimeout(flushTimer.current);
    flushTimer.current=null;
    if(timerRef.current) clearTimeout(timerRef.current);
    setResult(null);
    setRun(id); setEvents([]); setSelected(null); setBusy(true); setTab("Graph"); setGraphView("live");
    setTraceRun(trace.enabled?id:"");
    const stream = new EventSource("/api/runs/"+id+"/events");
    streamRef.current=stream;
    let recovering=false;
    const pending=new Map<number,EventRow>();
    function flush() {
      if(flushTimer.current) clearTimeout(flushTimer.current);
      flushTimer.current=null;
      if(!pending.size)return;
      const batch=new Map(pending);pending.clear();
      setEvents(old=>{
        const additions=new Map(batch);
        const updated=old.map(row=>{
          const next=additions.get(row.seq);
          if(next) {additions.delete(row.seq);return next;}
          return row;
        });
        if(!additions.size)return updated;
        const incoming=[...additions.values()].sort((a,b)=>a.seq-b.seq);
        const merged=[...updated,...incoming];
        return updated.length&&incoming[0].seq<updated[updated.length-1].seq
          ?merged.sort((a,b)=>a.seq-b.seq):merged;
      });
      setSelected(old=>old?batch.get(old.seq)??old:old);
    }
    async function recover(attempt=0) {
      if(streamRef.current!==stream)return;
      try {
        const output:RunResult=await api("/runs/"+id+"/result");
        if(streamRef.current!==stream)return;
        if(output.status!=="running") {
          stream.close();
          setResult(output); setBusy(false);
          if(output.status==="interrupted") {setTab("Approvals");setView("Inspect");}
          finishNotice(output.status); return;
        }
      } catch { /* Retry a temporarily unavailable backend. */ }
      if(attempt<30) timerRef.current=setTimeout(()=>void recover(attempt+1),1000);
      else {setBusy(false);setNotice("Unable to retrieve the result. Check the backend and run again.");}
    }
    function finishNotice(status?:string) {
      setNotice(status==="interrupted"?"Paused for approval. Open Approvals to continue.":"Run "+(status||"complete")+". See Agent output above.");
    }
    stream.onmessage = ev=>{
      let row:EventRow;
      try {row=JSON.parse(ev.data);} catch {return;}
      pending.set(row.seq,row);
      if(!flushTimer.current)flushTimer.current=setTimeout(flush,60);
      if(row.type==="result") setResult(row.data as RunResult);
      if(row.type==="trace_warning") setNotice(String(row.message));
      if(row.type==="history_warning"||row.type==="flow_warning") setNotice(String(row.message));
      if (row.type==="end") {
        flush();
        stream.close(); setBusy(false);
        if(row.status==="interrupted") {setTab("Approvals");setView("Inspect");}
        finishNotice(row.status);
      }
    };
    stream.onerror=()=>{
      flush();
      setNotice("Event stream disconnected. Reconnecting and checking the run.");
      if(!recovering){recovering=true;void recover();}
    };
  }
  async function start() {
    try {
      if (dirty || !sid) {setNotice("Build the agent with the current settings first.");return;}
      const r=await api("/runs",{session_id:sid,thread_id:thread,message:prompt,trace}); listen(r.run_id);
    } catch(e) {setNotice(String(e));}
  }
  async function resume(type?:string) {
    try {
      const d=type?{type}:JSON.parse(decision);
      const r=await api("/resume",{session_id:sid,thread_id:thread,decisions:[d],trace}); listen(r.run_id);
    } catch(e) {setNotice(String(e));}
  }
  async function inspect(path:string) {
    try {setExtra(await api(path));} catch(e) {setExtra(String(e));}
  }
  async function clear() {
    try {
      if (sid) await fetch("/api/sessions/"+sid,{method:"DELETE"});
      setSid(""); change("api_key",""); setGraph(null); setEvents([]); setSelected(null);
      setRun(""); setTraceRun(""); setResult(null);
      setNotice("Session and credentials cleared.");
    } catch(e) {setNotice(String(e));}
  }
  const info=(key:string)=><Info topic={getTopic(key)} onOpen={setHelp}/>;
  const field=(label:string,key:string,child:React.ReactElement<{id?:string}>,hint?:string)=>
    <Field label={label} topic={fieldHelp(key)} onHelp={setHelp} hint={hint}>{child}</Field>;
  const sectionHead=(icon:string,title:string,description:string,key:string)=>
    <div className="section-head"><span className="section-icon"><Icon name={icon}/></span>
      <div><div className="heading-line"><h2>{title}</h2>{info(key)}</div><p>{description}</p></div></div>;
  const toggle=(key:string,title:string,description:string,checked:boolean,update:(v:boolean)=>void)=>
    <div className="toggle-row" key={key}><label><input type="checkbox" checked={checked} onChange={e=>update(e.target.checked)}/>
      <span><strong>{title}</strong><small>{description}</small></span></label>{info(key)}</div>;
  const selectMode=(mode:Config["mode"])=>{setConfig(c=>({...c,mode,api_key:c.mode===mode?c.api_key:""}));setDirty(true);};
  const ready=Boolean(sid&&!dirty);

  function renderInspector() {
    const visible=events.filter(e=>e.type!=="flow"&&e.type.toLowerCase().includes(filter.toLowerCase())&&
      (tab==="Timeline"||(tab==="State"?["values","updates"].includes(e.type):["before_model","after_model","model_request","tool_request","tool_finished"].includes(e.type))));
    return <section className="panel inspector">
      {sectionHead("activity","Execution inspector","Explore the runtime, state and connected tools.","inspect")}
      {busy&&<button className="outline-button" onClick={()=>api("/runs/"+run+"/cancel",{}).catch(e=>setNotice(String(e)))}>Cancel run</button>}
      <nav className="inspector-nav" aria-label="Inspection views">{tabs.map(t=><div key={t} className={"inspect-tab "+(tab===t?"selected":"")}>
        <button aria-current={tab===t?"page":undefined} onClick={()=>{setTab(t);setExtra(null);setSelected(null);setFilter("");}}>{t}</button>{info(t)}
      </div>)}</nav>
      <div className="inspect-heading"><div className="heading-line"><h3>{tab}</h3>{info(tab)}</div>
        <p>{tabHelp[tab]}</p></div>
      {tab==="Deep trace"&&<TraceInspector runId={traceRun} busy={busy} onHelp={setHelp}/>}
      {tab==="Graph"&&<>
        <div className="flow-toolbar">
          <button className={graphView==="live"?"primary":"outline-button"} onClick={()=>setGraphView("live")}>Live execution</button>
          <button className={graphView==="compiled"?"primary":"outline-button"} onClick={()=>setGraphView("compiled")}>Compiled topology</button>
        </div>
        {graphView==="live"?<ExecutionGraph events={events} run={run} busy={busy} theme={theme} onHelp={setHelp}
          experimentsCollapsed={sidebarCollapsed} onToggleExperiments={()=>setSidebarCollapsed(v=>!v)}/>:
          <GraphExplorer graph={graph} theme={theme} onHelp={setHelp}/>}
      </>}
      {["Timeline","State","Middleware"].includes(tab)&&<>
        {field("Filter events","Timeline",<input placeholder="Filter by event type" value={filter} onChange={e=>setFilter(e.target.value)}/>)}
        <div className="event-split"><div className="event-list">
          {visible.map(e=><button className={"event-row "+(selected?.seq===e.seq?"selected":"")} key={e.seq} onClick={()=>setSelected(e)}>
            <span className="event-seq">{String(e.seq).padStart(2,"0")}</span><span><strong>{e.type}</strong><small>{(e.context as EventContext|undefined)?.summary||e.namespace?.join(" / ")||"Root graph"}{e.type==="message"&&e.complete===false?" · streaming":""}</small></span></button>)}
          {!visible.length&&<div className="empty-state"><Icon name="activity" size={24}/><strong>No matching events</strong><p>Run an agent or change the filter to see events.</p></div>}
        </div><div className="payload"><span className="eyebrow">EVENT CONTEXT</span>{selected?<>
          {Boolean(selected.context)&&<ContextView context={selected.context as EventContext}/>}
          <details className="context-block" open={!selected.context}><summary>Raw event</summary><pre>{JSON.stringify(selected,null,2)}</pre></details>
        </>:<p>Select an event to inspect its context.</p>}</div></div>
      </>}
      {tab==="MCP"&&<>
        <div className="action-buttons"><button className="primary" onClick={()=>inspect("/mcp/tools")}>List tools</button><button className="outline-button" onClick={()=>inspect("/mcp/protocol")}>List resources & prompts</button></div>
        {field("Read-only tool name","mcp",<input value={mcpName} onChange={e=>setMcpName(e.target.value)}/>)}
        {field("Arguments as JSON","mcp",<input value={mcpArgs} onChange={e=>setMcpArgs(e.target.value)}/>)}
        <button className="primary" onClick={async()=>{try{setExtra(await api("/mcp/invoke",{name:mcpName,arguments:JSON.parse(mcpArgs)}));}catch(e){setExtra(String(e));}}}>Call tool</button>
      </>}
      {tab==="Checkpoints"&&<button className="primary" onClick={()=>inspect("/threads/"+encodeURIComponent(thread)+"/history")}>Load thread history</button>}
      {tab==="Sources"&&<button className="primary" onClick={()=>inspect("/sources")}>Find source locations</button>}
      {tab==="Inventory"&&<button className="primary" onClick={()=>inspect("/inventory")}>Inspect installed SDK</button>}
      {tab==="Approvals"&&<>
        <div className="callout warning"><Icon name="info" size={18}/><p>Review the pending action in State before submitting a decision.</p></div>
        <div className="action-buttons"><button className="primary" disabled={!ready||busy} onClick={()=>resume("approve")}>Approve</button>
          <button className="outline-button" disabled={!ready||busy} onClick={()=>resume("reject")}>Reject</button></div>
        <details className="custom-decision"><summary>Custom decision JSON</summary>
          {field("Decision","Approvals",<input value={decision} onChange={e=>setDecision(e.target.value)}/>)}
          <button className="primary" disabled={!ready||busy} onClick={()=>resume()}>Submit decision</button></details>
      </>}
      {extra!==null&&<pre className="result-json">{typeof extra==="string"?extra:JSON.stringify(extra,null,2)}</pre>}
    </section>;
  }

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><span className="brand-mark"><Icon name="logo" size={25}/></span>
        <div><strong>Deep Agents</strong><span>Lab workspace</span></div></div>
      <div className="top-actions"><span className="local-status"><span className={"status-dot "+(Object.keys(presets).length?"online":"")}/>{Object.keys(presets).length?"Local workspace":"Connecting"}</span>
        {view!=="Docs"&&<button className="outline-button workspace-toggle" aria-expanded={!sidebarCollapsed}
          onClick={()=>setSidebarCollapsed(v=>!v)}>{sidebarCollapsed?"Show sidebar":"Hide sidebar"}</button>}
        <button className="outline-button theme-toggle" aria-label="Dark mode" aria-pressed={theme==="dark"}
          title={theme==="dark"?"Switch to light mode":"Switch to dark mode"} onClick={()=>setTheme(t=>t==="dark"?"light":"dark")}>
          <Icon name={theme==="dark"?"sun":"moon"} size={17}/><span>Dark mode</span></button>
        <button className="outline-button" onClick={()=>setView(view==="Docs"?"Configure":"Docs")}><Icon name="book" size={17}/> Documentation</button></div>
    </header>
    {view==="Docs"?<Documentation onBack={()=>setView("Configure")}/>:<div className={"workspace"+(sidebarCollapsed?" sidebar-collapsed":"")}>
      <aside className={"sidebar "+(mobileCatalog?"mobile-open":"")}>
        <button className="mobile-catalog-toggle" aria-expanded={mobileCatalog} onClick={()=>setMobileCatalog(v=>!v)}>
          <Icon name="grid" size={18}/><span>Experiments <small>{guide.title}</small></span><Icon name={mobileCatalog?"down":"chevron"} size={17}/>
        </button>
        <div className="sidebar-heading"><span className="eyebrow">WORKSPACE</span><div className="heading-line"><h2>Experiments</h2>{info("workspace")}</div></div>
        <div className="search-box"><Icon name="search" size={17}/><input aria-label="Search experiments" placeholder="Search experiments" value={search} onChange={e=>setSearch(e.target.value)}/></div>
        <div className="catalog-list">{groups.map(group=>{
          const entries=Object.entries(guides).filter(([,g])=>g.group===group&&(g.title+" "+g.about).toLowerCase().includes(search.toLowerCase()));
          const open=Boolean(search)||!collapsed.includes(group);
          return entries.length>0&&<div className="catalog-group" key={group}>
            <button className="group-toggle" aria-expanded={open} onClick={()=>setCollapsed(c=>c.includes(group)?c.filter(x=>x!==group):[...c,group])}>
              <span>{group}</span><Icon name={open?"down":"chevron"} size={15}/></button>
            {open&&<div className="group-items">{entries.map(([id,g])=><div className={"experiment-row "+(config.scenario===id?"active":"")} key={id}>
              <button className="experiment-select" disabled={busy||!presets[id]} onClick={()=>choose(id)}><span className="item-dot"/><span>{g.title}</span></button>
              <Info topic={experimentTopic(id)} onOpen={setHelp}/>
            </div>)}</div>}
          </div>;
        })}
        {search&&!Object.values(guides).some(g=>(g.title+" "+g.about).toLowerCase().includes(search.toLowerCase()))&&<p className="empty-search">No matching experiments.</p>}</div>
        <div className="sidebar-foot"><Icon name="layers" size={17}/><span>Deep Agents learning lab</span></div>
      </aside>
      <main className="main-area">
        <div className="breadcrumb"><Icon name="grid" size={15}/><span>Workspace</span><Icon name="chevron" size={14}/><span>{guide.group}</span></div>
        <div className="page-heading"><div><div className="eyebrow">EXPERIMENT STUDIO</div>
          <div className="heading-line"><h1>{guide.title}</h1><Info topic={experimentTopic(config.scenario)} onOpen={setHelp}/></div>
          <p className="lead">{guide.about}</p></div>
          <span className={"state-pill "+(busy?"running":ready?"ready":"")}><span className="status-dot"/>{busy?"Running":ready?"Agent ready":"Setup needed"}</span>
        </div>
        <nav className="stage-nav" aria-label="Workspace views">{(["Configure","Models","Run","History","Inspect"] as const).map((v,i)=>
          <button key={v} aria-current={view===v?"page":undefined} className={view===v?"selected":""} onClick={()=>setView(v)}>
            <Icon name={["sliders","cpu","play","file","activity"][i]} size={18}/>{v}</button>)}</nav>
        {notice&&<div className="notice" role="status"><Icon name="info" size={18}/><span>{notice}</span>
          <button className="icon-button" aria-label="Dismiss status" onClick={()=>setNotice("")}><Icon name="close" size={16}/></button></div>}
        {view==="Configure"&&<div className="view-content">
          <AgentProfiles profiles={profiles} id={profileId} name={profileName} description={profileDescription}
            disabled={busy||saving||profileBusy} onName={setProfileName} onDescription={setProfileDescription}
            onLoad={loadProfile} onNew={newProfile} onSave={()=>void saveProfile()} onDelete={()=>void deleteProfile()}
            onExport={exportProfile} onImport={file=>void importProfile(file)} onHelp={setHelp}/>
          <section className="panel">
            {sectionHead("cpu","Model configuration","Select the model that will power this experiment.","configure")}
            <div className="provider-grid">{([
              ["scripted","terminal","Scripted","Local · No API key"],
              ["gemini","bolt","Gemini","Google AI API"],
              ["azure","cloud","Azure OpenAI","Azure deployment"]
            ] as const).map(([mode,icon,title,sub])=><div key={mode} className={"provider "+(config.mode===mode?"selected":"")}>
              <button className="provider-select" disabled={busy} aria-pressed={config.mode===mode} onClick={()=>selectMode(mode)}>
                <span className="provider-icon"><Icon name={icon} size={21}/></span><span className="radio-mark"/>
                <strong>{title}</strong><small>{sub}</small>
              </button><Info topic={fieldHelp(mode)} onOpen={setHelp}/>
            </div>)}</div>
            <div className="callout"><Icon name="info" size={18}/><div><strong>{config.mode==="scripted"?"Local scripted model":"Live provider"}</strong>
              <p>{config.mode==="scripted"?"Replays the preset’s tool sequence. No external model calls are made.":"Requests are sent to your configured provider and may incur charges."}</p></div></div>
            {config.mode==="azure"&&<div className="field-grid provider-fields">
              {field("Resource endpoint","azure_endpoint",<input placeholder="https://my-resource.openai.azure.com" value={config.azure_endpoint} onChange={e=>change("azure_endpoint",e.target.value)}/>)}
              {field("Deployment name","azure_deployment",<input value={config.azure_deployment} onChange={e=>change("azure_deployment",e.target.value)}/>)}
              {field("Authentication","azure_auth",<select value={config.azure_auth} onChange={e=>{setConfig(c=>({...c,azure_auth:e.target.value as Config["azure_auth"],api_key:""}));setDirty(true);}}><option value="key">API key</option><option value="entra">Microsoft Entra ID</option></select>)}
              {config.azure_auth==="key"&&field("Azure API key","api_key",<input type="password" autoComplete="off" value={config.api_key} onChange={e=>change("api_key",e.target.value)}/>)}
              {field("API format","azure_api_style",<select value={config.azure_api_style} onChange={e=>change("azure_api_style",e.target.value as Config["azure_api_style"])}><option value="v1">Azure v1</option><option value="dated">Dated API</option></select>)}
              {config.azure_api_style==="dated"&&field("API version","azure_api_version",<input placeholder="2024-10-21" value={config.azure_api_version} onChange={e=>change("azure_api_version",e.target.value)}/>)}
              {toggle("azure_send_temperature","Send temperature","Enable only if the deployment supports it.",config.azure_send_temperature,v=>change("azure_send_temperature",v))}
            </div>}
            {config.mode==="gemini"&&<div className="field-grid provider-fields">
              {field("Gemini API key","api_key",<input type="password" autoComplete="off" value={config.api_key} onChange={e=>change("api_key",e.target.value)}/>)}
              {field("Model ID","model",<input value={config.model} onChange={e=>change("model",e.target.value)}/>)}
            </div>}
          </section>
          <section className="panel advanced-panel">
            <div className="advanced-info"><Info topic={{title:"Advanced settings",summary:"Customize model limits, storage, capabilities, tools and middleware.",details:["Changes take effect after building the agent again. Use the preset defaults for a first experiment."]}} onOpen={setHelp}/></div>
            <details><summary><span className="section-icon neutral"><Icon name="sliders"/></span><span className="summary-text"><strong>Advanced settings</strong><small>Model limits, capabilities, tools and middleware</small></span><Icon name="down" size={18}/></summary>
              <div className="advanced-body">
                <div className="field-grid">
                  {field("Temperature","temperature",<input type="number" min="0" max="2" step=".1" value={config.temperature} onChange={e=>change("temperature",Number(e.target.value))}/>)}
                  {field("Max output tokens","max_tokens",<input type="number" min="128" max="32768" value={config.max_tokens} onChange={e=>change("max_tokens",Number(e.target.value))}/>)}
                  {field("Graph recursion limit","recursion_limit",<input type="number" min="5" max="200" value={config.recursion_limit} onChange={e=>change("recursion_limit",Number(e.target.value))}/>)}
                  {field("Storage backend","backend",<select value={config.backend} onChange={e=>change("backend",e.target.value as Config["backend"])}><option value="state">Thread state</option><option value="store">State + shared store</option></select>)}
                </div>
                {field("System prompt","system_prompt",<textarea value={config.system_prompt} onChange={e=>change("system_prompt",e.target.value)}/>)}
                <h3>Agent capabilities</h3>
                {controls.map(([key,title,desc])=>toggle(key,title,desc,config[key],v=>change(key,v)))}
                <h3>Tool sources</h3>
                {(["local","mcp"] as const).map(k=>toggle(k,k==="local"?"Python tools":"MCP tools",k==="local"?"Functions inside the backend.":"Tools on the server at port 8001.",config.tools.includes(k),v=>change("tools",v?[...config.tools,k]:config.tools.filter(x=>x!==k))))}
                <h3>Middleware</h3>
                {Object.entries(middlewareInfo).map(([k,d])=>toggle(k,k[0].toUpperCase()+k.slice(1),d,config.middleware.includes(k),v=>change("middleware",v?[...config.middleware,k]:config.middleware.filter(x=>x!==k))))}
              </div>
            </details>
          </section>
          {guide.mcp&&<div className="callout warning"><Icon name="info" size={18}/><p>Start <code>run_mcp_server.py</code> before building this experiment.</p></div>}
          <div className="action-bar"><div><strong>Build configuration</strong><small>{ready?"Current agent is ready to run.":"Compile the agent with the selected settings."}</small></div>
            <div className="action-buttons"><button className="outline-button" disabled={busy||saving} onClick={clear}>Clear session</button>{info("clear")}
              <button className="primary" disabled={busy||saving||profileBusy} onClick={save}><Icon name="layers" size={17}/>{saving?"Building…":"Build agent"}</button>{info("build")}</div></div>
        </div>}
        {view==="Models"&&<ModelLibrary config={config} onApply={settings=>{setConfig(c=>({...c,...settings,api_key:""}));setDirty(true);setView("Configure");}}/>}
        {view==="History"&&<RunHistory busy={busy} onOpen={r=>{void (async()=>{try {
          const output:RunResult=await api("/runs/"+r.id+"/result");
          setEvents([]);setRun(r.id);setTraceRun(r.id);setThread(r.thread_id);setResult(output);setBusy(false);
          setTab("Graph");setGraphView("live");setView("Inspect");
        }catch(e){setNotice(String(e));}})();}}/>}
        {view==="Run"&&<div className="view-content"><section className="panel">
          {sectionHead("play","Run an experiment","Send a message to the configured agent.","run")}
          <div className="callout"><Icon name="info" size={18}/><div><strong>Suggested message</strong><p>{guide.prompt}</p></div></div>
          {field("Thread ID","thread",<input value={thread} disabled={busy} onChange={e=>setThread(e.target.value)}/>,"Reuse an ID to continue its checkpoint history.")}
          {field("Message to the agent","message",<textarea value={prompt} disabled={busy} onChange={e=>setPrompt(e.target.value)}/>)}
          <div className="action-buttons">
            <button className="primary" disabled={!ready||busy||saving} onClick={()=>{setView("Inspect");void start();}}><Icon name="play" size={16}/> Run agent</button>
            <button className="outline-button" disabled={!busy} onClick={()=>api("/runs/"+run+"/cancel",{}).catch(e=>setNotice(String(e)))}>Cancel run</button>
            <button className="text-button" onClick={()=>setView("Configure")}>Edit configuration</button>
          </div>
          {!ready&&<p className="muted">Build the current configuration before running.</p>}
        </section><TraceSettings value={trace} onChange={setTrace} onHelp={setHelp}/></div>}
        {view==="Inspect"&&<div className="view-content">
          <ResultPanel result={result} busy={busy} run={run} onHelp={setHelp}/>
          {renderInspector()}
        </div>}
      </main>
    </div>}
    {help&&<InfoDialog topic={help} onClose={()=>setHelp(null)}/>}
  </div>;
}

createRoot(document.getElementById("root")!).render(<App/>);
