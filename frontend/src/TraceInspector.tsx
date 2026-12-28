import React, { useEffect, useState } from "react";
import { Field, Icon, Info, type HelpTopic } from "./ui";
import { ContextView, type EventContext } from "./TraceContext";

export type TraceOptions = {
  enabled:boolean; python_lines:boolean; max_events:number; max_megabytes:number;
  max_depth:number; max_items:number; max_string:number;
};
export const defaultTrace:TraceOptions = {
  enabled:true, python_lines:false, max_events:20000, max_megabytes:64,
  max_depth:8, max_items:150, max_string:32000
};
const traceHelp:HelpTopic = {
  title:"Execution tracing",
  summary:"Record detailed graph state, model inputs and outputs, and tool calls to a local trace.",
  details:["Maximum detail also records Python calls, lines, returns, exceptions and changes to visible local variables in the lab and agent libraries. This can make runs much slower.",
    "Traces may contain private prompts and tool data. Credentials are redacted on a best-effort basis. Limits and unsupported execution layers can leave gaps."]
};
type TraceStatus = {
  run_id:string; thread_id:string; count:number; bytes:number; closed:boolean;
  counts:Record<string,number>; kinds?:Record<string,number>; stopped:Record<string,string>;
  warnings:string[]; options:TraceOptions
};
type TraceEvent = {seq:number; ms:number; kind:string; category:string; data:unknown; context?:EventContext};
type TracePage = {status:TraceStatus; events:TraceEvent[]; next_after:number; has_more:boolean};

export function TraceSettings({value,onChange,onHelp}:{value:TraceOptions; onChange:(v:TraceOptions)=>void; onHelp:(t:HelpTopic)=>void}) {
  const mode=value.enabled?(value.python_lines?"maximum":"calls"):"off";
  const limits:[keyof TraceOptions,string,number,number,string][] = [
    ["max_events","Event budget",100,100000,"Maximum detail reserves 75% for Python events and 25% for boundaries."],
    ["max_megabytes","Disk budget (MB)",1,256,"Maximum detail uses the same split for disk space."],
    ["max_depth","Object depth",1,12,"Nested objects are marked when the depth limit is reached."],
    ["max_items","Items per collection",10,1000,"Limits lists, sets and mappings."],
    ["max_string","String length",256,1000000,"Long strings are marked as truncated."]
  ];
  return <section className="panel trace-settings">
    <div className="section-head"><span className="section-icon"><Icon name="activity"/></span>
      <div><div className="heading-line"><h2>Execution tracing</h2><Info topic={traceHelp} onOpen={onHelp}/></div>
        <p>Choose how much runtime detail to capture for this run.</p></div></div>
    <Field label="Capture level" topic={traceHelp} onHelp={onHelp}>
      <select value={mode} onChange={e=>onChange({...value,enabled:e.target.value!=="off",python_lines:e.target.value==="maximum"})}>
        <option value="off">Off</option>
        <option value="calls">Graph, model and tool boundaries</option>
        <option value="maximum">Maximum detail · Python lines</option>
      </select>
    </Field>
    {mode==="maximum"&&<div className="callout warning"><Icon name="info" size={18}/><p>Python tracing can slow execution considerably and produce large local files. Existing debugger tracing takes priority.</p></div>}
    {value.enabled&&<details className="trace-limits"><summary>Trace limits</summary><div className="field-grid">
      {limits.map(([key,label,min,max,hint])=><Field key={key} label={label}
        topic={{title:label,summary:hint}} onHelp={onHelp}>
        <input type="number" min={min} max={max} value={value[key] as number}
          onChange={e=>onChange({...value,[key]:Number(e.target.value)})}
          onBlur={()=>onChange({...value,[key]:Math.min(max,Math.max(min,Number(value[key])||min))})}/>
      </Field>)}
    </div></details>}
  </section>;
}

async function read<T>(url:string, signal?:AbortSignal):Promise<T> {
  const response=await fetch(url,{signal});
  if(response.status===404&&url==="/api/traces") {
    throw new Error("Trace API unavailable. Restart the backend to load the updated tracing code.");
  }
  if(response.status===404&&url.startsWith("/api/traces/")) {
    throw new Error("No deep trace was recorded or retained for this run. Its execution graph is available separately.");
  }
  const data=await response.json();
  if(!response.ok) throw new Error(typeof data.detail==="string"?data.detail:"Trace request failed");
  return data as T;
}

export function TraceInspector({runId,busy,onHelp}:{runId:string; busy:boolean; onHelp:(t:HelpTopic)=>void}) {
  const [runs,setRuns]=useState<TraceStatus[]>([]);
  const [selectedRun,setSelectedRun]=useState(runId);
  const [page,setPage]=useState<TracePage|null>(null);
  const [selected,setSelected]=useState<TraceEvent|null>(null);
  const [kind,setKind]=useState("");
  const [category,setCategory]=useState("");
  const [format,setFormat]=useState("jsonl");
  const [exportScope,setExportScope]=useState("filtered");
  const [draft,setDraft]=useState("");
  const [query,setQuery]=useState("");
  const [cursor,setCursor]=useState(0);
  const [back,setBack]=useState<number[]>([]);
  const [refresh,setRefresh]=useState(0);
  const [error,setError]=useState("");
  useEffect(()=>{
    if(!runId) return;
    setSelectedRun(runId);setCursor(0);setBack([]);setSelected(null);
    setKind("");setCategory("");setQuery("");setDraft("");setPage(null);
  },[runId]);
  useEffect(()=>{
    const controller=new AbortController();
    read<TraceStatus[]>("/api/traces",controller.signal).then(rows=>{
      if(!controller.signal.aborted) setRuns(rows);
    }).catch(e=>{if(!controller.signal.aborted)setError(String(e));});
    return ()=>controller.abort();
  },[refresh,selectedRun]);
  useEffect(()=>{
    if(!selectedRun) {setPage(null);return;}
    const controller=new AbortController();
    const params=new URLSearchParams({after:String(cursor),limit:"50",kind,query,category});
    read<TracePage>("/api/traces/"+selectedRun+"?"+params,controller.signal).then(p=>{
      if(controller.signal.aborted)return;
      setPage(p);setError("");
      setSelected(old=>p.events.find(e=>e.seq===old?.seq)??
        p.events.find(e=>e.kind==="model_call"||e.kind==="tool_call")??p.events[0]??null);
    }).catch(e=>{if(!controller.signal.aborted){setPage(null);setSelected(null);setError(String(e));}});
    return ()=>controller.abort();
  },[selectedRun,cursor,kind,category,query,refresh]);
  useEffect(()=>{
    if(!busy||selectedRun!==runId) return;
    const timer=window.setInterval(()=>setRefresh(v=>v+1),2500);
    return ()=>window.clearInterval(timer);
  },[busy,selectedRun,runId]);
  function resetPage() {setCursor(0);setBack([]);setSelected(null);}
  function chooseRun(id:string) {setSelectedRun(id);setPage(null);setKind("");setCategory("");setQuery("");setDraft("");resetPage();}
  function related(id:string) {setKind("");setCategory("");setDraft(id);setQuery(id);resetPage();}
  const exportParams=new URLSearchParams({format,...(exportScope==="filtered"?{kind,category,query}:{})});
  const options=[...new Set([...(runId?[runId]:[]),...runs.map(r=>r.run_id)])];
  return <div className="trace-inspector">
    <div className="heading-line"><h3>Deep trace</h3><Info topic={traceHelp} onOpen={onHelp}/></div>
    <p>Inspect captured calls, graph data and Python frame changes. Select an event for its complete captured payload.</p>
    <div className="field-grid trace-filters">
      <Field label="Trace run" topic={{title:"Trace run",summary:"Select the current run or a saved local trace."}} onHelp={onHelp}>
        <select value={selectedRun} onChange={e=>chooseRun(e.target.value)}>
          {!selectedRun&&<option value="">Select a trace</option>}
          {options.map(id=><option key={id} value={id}>{id===runId?"Current run":runs.find(r=>r.run_id===id)?.thread_id||"Saved run"} · {id.slice(0,8)}</option>)}
        </select>
      </Field>
      <Field label="Event kind" topic={{title:"Event kind",summary:"Filter by the recorded event type across the trace."}} onHelp={onHelp}>
        <select value={kind} onChange={e=>{setKind(e.target.value);resetPage();}}>
          <option value="">All kinds</option>
          {Object.keys(page?.status.kinds??{}).sort().map(k=><option key={k} value={k}>{k}</option>)}
        </select>
      </Field>
      <Field label="Event category" topic={{title:"Event category",summary:"Boundary events describe graph, model and tool activity. Python events describe individual frames."}} onHelp={onHelp}>
        <select value={category} onChange={e=>{setCategory(e.target.value);resetPage();}}>
          <option value="">All categories</option><option value="boundary">Graph, model and tools</option><option value="python">Python frames</option>
        </select>
      </Field>
    </div>
    <form className="trace-search" onSubmit={e=>{e.preventDefault();setQuery(draft);resetPage();}}>
      <input aria-label="Search trace payloads" placeholder="Search payloads, functions or paths" value={draft} maxLength={200} onChange={e=>setDraft(e.target.value)}/>
      <button className="outline-button" type="submit"><Icon name="search" size={16}/> Search</button>
      <button className="outline-button" type="button" onClick={()=>setRefresh(v=>v+1)}>Refresh</button>
    </form>
    {error&&<div className="notice" role="status">{error}</div>}
    {page&&<>
      <div className="callout"><Icon name="info" size={18}/><div>
        <strong>{page.status.count.toLocaleString()} events · {(page.status.bytes/1048576).toFixed(1)} MB · {page.status.closed?"Saved":"Recording"}</strong>
        <p>{page.status.counts.boundary} boundary events · {page.status.counts.python} Python events</p>
        {Object.entries(page.status.stopped).map(([k,v])=><p key={k}>{k} capture stopped · {v}</p>)}
        {page.status.warnings.map(w=><p key={w}>{w}</p>)}
      </div></div>
      {page.status.closed&&<div className="trace-export action-buttons">
        <Field label="Export format" topic={{title:"Export format",summary:"JSONL preserves one event per line. JSON exports an array. CSV is useful for spreadsheets."}} onHelp={onHelp}>
          <select value={format} onChange={e=>setFormat(e.target.value)}><option value="jsonl">JSONL</option><option value="json">JSON</option><option value="csv">CSV</option></select>
        </Field>
        <Field label="Export scope" topic={{title:"Export scope",summary:"Download the complete recording or only events matching the current filters."}} onHelp={onHelp}>
          <select value={exportScope} onChange={e=>setExportScope(e.target.value)}><option value="filtered">Current filters</option><option value="all">Entire trace</option></select>
        </Field>
        <a className="outline-button trace-download" href={"/api/traces/"+selectedRun+"/download?"+exportParams} download>Download trace</a>
      </div>}
      <div className="event-split trace-split">
        <div className="event-list">
          {page.events.map(e=><button key={e.seq} className={"event-row "+(selected?.seq===e.seq?"selected":"")} onClick={()=>setSelected(e)}>
            <span className="event-seq">{e.seq}</span><span><strong>{e.context?.summary||e.kind}</strong><small>{e.kind} · {e.ms.toFixed(1)} ms</small>
              {e.context?.sender&&<small>{e.context.sender} → {e.context.receiver}</small>}</span></button>)}
          {!page.events.length&&<p className="muted">No matching captured events.</p>}
        </div>
        <div className="payload"><span className="eyebrow">{selected?`EVENT ${selected.seq} · ${selected.kind}`:"EVENT PAYLOAD"}</span>
          {selected?<><ContextView context={selected.context} onRelated={related}/>
            <details className="context-block"><summary>Raw captured payload</summary><pre>{JSON.stringify(selected.data,null,2)}</pre></details></>:<p>Select an event to inspect its context.</p>}</div>
      </div>
      <div className="action-buttons">
        <button className="outline-button" disabled={!back.length} onClick={()=>{setCursor(back[back.length-1]);setBack(b=>b.slice(0,-1));setSelected(null);}}>Previous</button>
        <button className="outline-button" disabled={!page.has_more} onClick={()=>{setBack(b=>[...b,cursor]);setCursor(page.next_after);setSelected(null);}}>Next</button>
      </div>
    </>}
    {!page&&!error&&<p className="muted">Run with tracing enabled to create a local trace, or select a saved run.</p>}
  </div>;
}
