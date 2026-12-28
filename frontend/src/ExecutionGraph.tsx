import React, { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlow, Background, Controls, Handle, Position, MarkerType, useNodesState,
  type Node, type Edge, type ReactFlowInstance, type NodeProps } from "@xyflow/react";
import type { EventRow } from "./catalog";
import { Info, type HelpTopic } from "./ui";

type FlowEvent = {
  run_id?:string; id:number; kind:string; category:string; source:string; target:string; trigger:string;
  namespace:string[]; scope:string; node?:string; step?:number; ms:number;
  call_id?:string; tool_call_id?:string; task_id?:string;
  parents:{id:number; relation:string}[]; context:unknown; payload:unknown; complete?:boolean;
};
const lanes = ["graph","middleware","model","tools","messages","state","memory","runtime"];
const colors:Record<string,string> = {graph:"#6479ca",middleware:"#a36ac7",model:"#397fc4",
  tools:"#c07b36",messages:"#299b86",state:"#667c94",memory:"#ac668c",runtime:"#777c89"};
const knownKinds:Record<string,string[]> = {
  graph:["run_started","run_finished","graph_tasks"],
  middleware:["middleware_enter","middleware_exit","middleware_error","before_model","after_model","graph_tasks"],
  model:["model_request","model_call","model_result","model_error","model_duration"],
  tools:["tool_request","tool_finished","tool_call","tool_result","tool_error","tool_duration","graph_tools"],
  messages:["graph_messages"], state:["graph_updates","graph_values"],
  memory:["graph_checkpoints"], runtime:["graph_custom"]
};
const kindKey=(category:string,kind:string)=>category+":"+kind;
const column:Record<string,number> = {graph:0,runtime:0,middleware:1,model:2,tools:2,messages:3,state:3,memory:3};
const help:HelpTopic = {title:"Live execution graph",summary:"Each card is an observed runtime event. Select a card or connection to inspect its data.",
  details:["Solid connections correlate a task, invocation or tool call. Dashed connections show observed order when the runtime supplies no causal ID.",
    "The graph includes streamed messages as one updating card per message. Middleware cards show the hook input and return value.",
    "SDK graph tasks, state, checkpoints and custom events are included when emitted. Internal operations without runtime instrumentation are not observable here."]};
const title = (s:string) => s.replace(/^(graph_|middleware_)/,"").replaceAll("_"," ");
const short = (s:string,n=36) => s.length>n?s.slice(0,n-1)+"…":s;
const eventTitle = (r:FlowEvent) => {
  if(r.tool_call_id&&!r.kind.startsWith("middleware_"))return title(r.kind)+" / "+r.tool_call_id;
  const p=r.payload as {middleware?:string;hook?:string}|null;
  return r.kind.startsWith("middleware_")&&p?.middleware
    ? `${p.middleware} · ${p.hook??"hook"} · ${title(r.kind)}` : title(r.kind);
};
const laneX = (r:FlowEvent) => (column[r.category]??0)*255;
const CARD_HEIGHT=110, ROW_HEIGHT=138;
function preview(row:FlowEvent) {
  const p=row.payload as Record<string,unknown>|null;
  if(!p||typeof p!=="object")return "";
  const object=(v:unknown)=>v&&typeof v==="object"?v as Record<string,unknown>:null;
  const call=object(p.tool_call);
  if(call)return short(String(call.name??"Tool")+" "+JSON.stringify(call.args??{}),52);
  const messageText=(v:unknown):string=>{
    const m=object(v);if(!m)return typeof v==="string"?v:"";
    if(Array.isArray(m.tool_calls)&&m.tool_calls.length) return "Tool: "+m.tool_calls.map(c=>object(c)?.name??"unknown").join(", ");
    return typeof m.content==="string"?m.content:"";
  };
  const messages=p.messages??object(p.input)?.messages??object(p.result)?.messages??object(p.output)?.messages;
  const text=messageText(p.message)|| (Array.isArray(messages)?messageText(messages[messages.length-1]):"");
  if(text)return short(text.replace(/\s+/g," "),52);
  if(p.tool_name)return short(String(p.tool_name),52);
  const state=object(p.input)??object(p.output)??object(p.result);
  if(state)return short("Fields: "+Object.keys(state).join(", "),52);
  return typeof p.error==="string"?p.error:"";
}
const escape = (s:string) => s.replace(/[<>&"']/g,c=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&apos;"}[c]??c));
function save(name:string, content:string, mime:string) {
  const url=URL.createObjectURL(new Blob([content],{type:mime}));
  const a=document.createElement("a");a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const Card = memo(function Card({data,selected}:NodeProps) {
  const row=data.row as FlowEvent;
  return <div className={"flow-card"+(selected?" active":"")} style={{borderLeftColor:colors[row.category]}}>
    <Handle type="target" position={Position.Top}/>
    <div className="flow-card-meta"><span>{row.category} · #{row.id}</span><span>{Math.round(row.ms)} ms</span></div>
    <strong title={eventTitle(row)}>{eventTitle(row)}</strong>
    <div className="flow-card-route" title={row.source+" → "+row.target}>{short(row.source,24)} → {short(row.target,24)}</div>
    <div className="flow-card-preview" title={preview(row)}>{preview(row)}</div>
    <Handle type="source" position={Position.Bottom}/>
  </div>;
});
const nodeTypes = {event:Card};

function PayloadView({row}:{row:FlowEvent}) {
  const context=row.context as {messages?:{sender?:string;recipient?:string;role?:string;content?:unknown;tool_calls?:unknown[]}[]}|null;
  const payload=row.payload as Record<string,unknown>|null;
  const fields=payload&&typeof payload==="object"?["input","output","result","tool_call","messages","system_message",
    "tools","arguments","settings","error","message","ms"].filter(k=>payload[k]!==undefined&&payload[k]!==null):[];
  return <>
    {context?.messages?.length? <details open><summary>Message routes</summary>
      {context.messages.map((m,i)=><div className="flow-message" key={i}>
        <strong>{m.sender??m.role??"Message"} → {m.recipient??"Unknown"}</strong>
        <pre>{typeof m.content==="string"?m.content:JSON.stringify(m.content,null,2)}</pre>
        {Boolean(m.tool_calls?.length)&&<pre>{JSON.stringify(m.tool_calls,null,2)}</pre>}
      </div>)}</details>:null}
    {fields.map(k=><details key={k} open={["input","output","result","tool_call"].includes(k)}>
      <summary>{k.replaceAll("_"," ")}</summary><pre>{JSON.stringify(payload?.[k],null,2)}</pre>
    </details>)}
    <details open={!fields.length}><summary>Complete captured payload</summary><pre>{JSON.stringify(row.payload,null,2)}</pre></details>
  </>;
}

function svg(nodes:Node[], edges:Edge[]) {
  if(!nodes.length) return '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
  const minX=Math.min(...nodes.map(n=>n.position.x))-20, minY=Math.min(...nodes.map(n=>n.position.y))-20;
  const w=Math.max(...nodes.map(n=>n.position.x))+250-minX, h=Math.max(...nodes.map(n=>n.position.y))+CARD_HEIGHT+20-minY;
  const lookup=new Map(nodes.map(n=>[n.id,n]));
  const lines=edges.map(e=>{
    const a=lookup.get(e.source),b=lookup.get(e.target);if(!a||!b)return "";
    const x=a.position.x+115,y=a.position.y+CARD_HEIGHT,xx=b.position.x+115,yy=b.position.y;
    return `<path d="M ${x} ${y} C ${x} ${y+35}, ${xx} ${yy-35}, ${xx} ${yy}" fill="none" stroke="#77849b" ${e.data?.order?'stroke-dasharray="5 4"':""} marker-end="url(#a)"/>`;
  }).join("");
  const boxes=nodes.map(n=>{const r=n.data.row as FlowEvent, x=n.position.x,y=n.position.y;
    return `<g><rect x="${x}" y="${y}" width="230" height="${CARD_HEIGHT}" rx="8" fill="#f4f6fb" stroke="${colors[r.category]}"/><text x="${x+10}" y="${y+20}" font-size="11" fill="#46536a">#${r.id} · ${escape(r.category)}</text><text x="${x+10}" y="${y+42}" font-size="13" fill="#182238">${escape(short(eventTitle(r),32))}</text><text x="${x+10}" y="${y+64}" font-size="10" fill="#46536a">${escape(short(r.source+" → "+r.target,36))}</text><text x="${x+10}" y="${y+84}" font-size="10" fill="#46536a">${escape(preview(r))}</text></g>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${w} ${h}" font-family="Arial"><defs><marker id="a" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#77849b"/></marker></defs>${lines}${boxes}</svg>`;
}

export function ExecutionGraph({events,run,thread,archived,busy,theme,onHelp,experimentsCollapsed,onToggleExperiments}:{
  events:EventRow[];run:string;thread:string;archived:boolean;busy:boolean;theme:"light"|"dark";onHelp:(t:HelpTopic)=>void;
  experimentsCollapsed:boolean;onToggleExperiments:()=>void
}) {
  const [loadError,setLoadError]=useState("");
  const [history,setHistory]=useState<FlowEvent[]>([]);
  const [categories,setCategories]=useState<string[]>(lanes),[excluded,setExcluded]=useState<string[]>([]);
  const [search,setSearch]=useState("");
  const [minTime,setMinTime]=useState(""),[maxTime,setMaxTime]=useState("");
  const [presetName,setPresetName]=useState("");
  const [presets,setPresets]=useState<Record<string,{categories:string[];excluded:string[];search:string;minTime:string;maxTime:string}>>(()=>{
    try {return JSON.parse(localStorage.getItem("deep-agents-graph-filters")||"{}");}catch{return {};}
  });
  const deferredSearch=useDeferredValue(search.trim().toLowerCase());
  const [focus,setFocus]=useState(false);
  const [fullscreen,setFullscreen]=useState(false);
  const [fullscreenFilters,setFullscreenFilters]=useState(false);
  const [inspectorSize,setInspectorSize]=useState(()=>{
    try {const n=Number(localStorage.getItem("deep-agents-inspector-size"));return n>=25&&n<=60?n:36;}catch{return 36;}
  });
  const [jumpId,setJumpId]=useState("");
  const [narrow,setNarrow]=useState(()=>window.matchMedia("(max-width: 760px)").matches);
  const [inspectorCollapsed,setInspectorCollapsed]=useState(false);
  const [follow,setFollow]=useState(true);
  const [allLinks,setAllLinks]=useState(false);
  const [selected,setSelected]=useState<{node?:number;edge?:string}|null>(null);
  const [nodes,setNodes,onNodesChange]=useNodesState<Node>([]);
  const positions=useRef(new Map<string,{x:number;y:number}>());
  const instance=useRef<ReactFlowInstance|null>(null);
  const canvas=useRef<HTMLDivElement>(null);
  const detail=useRef<HTMLDivElement>(null);
  const root=useRef<HTMLDivElement>(null);
  const workbench=useRef<HTMLDivElement>(null);
  const fullscreenButton=useRef<HTMLButtonElement>(null);
  const nativeFullscreen=useRef(false);
  const savedViewport=useRef<ReturnType<ReactFlowInstance["getViewport"]>|null>(null);
  const wasFullscreen=useRef(false);
  const enterFullscreen=()=>{
    savedViewport.current=instance.current?.getViewport()??null;
    setFocus(false);setInspectorCollapsed(false);setFullscreenFilters(false);setFullscreen(true);
    if(root.current?.requestFullscreen&&document.fullscreenEnabled) {
      void root.current.requestFullscreen().catch(()=>{/* Use the viewport fallback. */});
    }
  };
  const exitFullscreen=()=>{
    if(document.fullscreenElement===root.current)void document.exitFullscreen().catch(()=>{});
    nativeFullscreen.current=false;setFullscreen(false);
    requestAnimationFrame(()=>fullscreenButton.current?.focus());
  };
  useEffect(()=>{
    const changed=()=>{
      if(document.fullscreenElement===root.current)nativeFullscreen.current=true;
      else if(nativeFullscreen.current) {
        nativeFullscreen.current=false;setFullscreen(false);
        requestAnimationFrame(()=>fullscreenButton.current?.focus());
      }
    };
    const media=window.matchMedia("(max-width: 760px)");
    const resized=()=>setNarrow(media.matches);
    document.addEventListener("fullscreenchange",changed);
    media.addEventListener("change",resized);
    return ()=>{document.removeEventListener("fullscreenchange",changed);media.removeEventListener("change",resized);};
  },[]);
  useEffect(()=>{
    if(!fullscreen)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow="hidden";
    const key=(e:KeyboardEvent)=>{
      if(e.key==="Escape"&&!document.fullscreenElement) {setFullscreen(false);requestAnimationFrame(()=>fullscreenButton.current?.focus());}
      if(e.key==="Tab"&&root.current) {
        const items=[...root.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), summary, [tabindex="0"]')]
          .filter(el=>el.getClientRects().length>0);
        if(!items.length)return;
        if(e.shiftKey&&document.activeElement===items[0]) {e.preventDefault();items[items.length-1].focus();}
        else if(!e.shiftKey&&document.activeElement===items[items.length-1]) {e.preventDefault();items[0].focus();}
      }
    };
    window.addEventListener("keydown",key);
    return ()=>{document.body.style.overflow=previous;window.removeEventListener("keydown",key);};
  },[fullscreen]);
  const resizeInspector=(value:number)=>setInspectorSize(Math.max(25,Math.min(60,value)));
  useEffect(()=>{try{localStorage.setItem("deep-agents-inspector-size",String(inspectorSize));}catch{/* Storage may be unavailable. */}},[inspectorSize]);
  const [initialized,setInitialized]=useState(false);
  useEffect(()=>{
    if(!run)return;
    setLoadError("");
    const controller=new AbortController();
    async function load() {
      let after=0;const result:FlowEvent[]=[];
      try {
        do {
          const response=await fetch(`/api/runs/${run}/flow?after=${after}&limit=500`,{signal:controller.signal});
          if(!response.ok)throw Error("Could not load graph for run "+run);
          const page=await response.json() as {run_id:string;events:FlowEvent[];next_after:number;has_more:boolean};
          if(page.run_id!==run||page.events.some(r=>r.run_id&&r.run_id!==run))
            throw Error("Graph response belongs to a different run.");
          result.push(...page.events);
          if(!page.has_more||page.next_after<=after)break;
          after=page.next_after;
        } while(!controller.signal.aborted);
        if(!controller.signal.aborted)setHistory(result);
      } catch(error) {if(!controller.signal.aborted)setLoadError(String(error));}
    }
    void load();
    return ()=>controller.abort();
  },[run,busy]);
  const rows=useMemo(()=>{
    const map=new Map<number,FlowEvent>(history.map(r=>[r.id,r]));
    for(const e of events) if(e.type==="flow"&&e.run_id===run) {
      const r=e.data as FlowEvent;
      // A completed archive may have the final revision of a streamed message.
      if(r.run_id===run&&(!map.get(r.id)?.complete||r.complete))map.set(r.id,r);
    }
    return [...map.values()].sort((a,b)=>a.id-b.id);
  },[history,events,run]);
  const kinds=useMemo(()=>{
    const result:Record<string,Set<string>>=Object.fromEntries(lanes.map(c=>[c,new Set(knownKinds[c]??[])]));
    for(const r of rows) (result[r.category]??=new Set()).add(r.kind);
    return result;
  },[rows]);
  const counts=useMemo(()=>{
    const result:Record<string,number>={};
    for(const r of rows) result[r.category]=(result[r.category]??0)+1;
    return result;
  },[rows]);
  const toggleCategory=(c:string)=>setCategories(old=>old.includes(c)?old.filter(x=>x!==c):[...old,c]);
  const toggleKind=(c:string,k:string)=>setExcluded(old=>old.includes(kindKey(c,k))
    ?old.filter(x=>x!==kindKey(c,k)):[...old,kindKey(c,k)]);
  const setGroupKinds=(c:string,enabled:boolean)=>setExcluded(old=>{
    const keys=new Set([...(kinds[c]??[])].map(k=>kindKey(c,k)));
    return [...old.filter(k=>!keys.has(k)),...(enabled?[]:keys)];
  });
  const visible=useMemo(()=>rows.filter(r=>categories.includes(r.category)&&!excluded.includes(kindKey(r.category,r.kind))&&
    (!minTime||r.ms>=Number(minTime))&&(!maxTime||r.ms<=Number(maxTime))&&
    (!deferredSearch||[r.kind,r.source,r.target,r.scope,r.node,r.trigger,r.tool_call_id,r.task_id,r.call_id].join(" ").toLowerCase().includes(deferredSearch))),
    [rows,categories,excluded,deferredSearch,minTime,maxTime]);
  const topologyKey=useMemo(()=>JSON.stringify([rows.map(r=>[r.id,r.parents]),visible.map(r=>r.id)]),[rows,visible]);
  const edges=useMemo(()=>{
    const shown=new Set(visible.map(r=>r.id)), byId=new Map(rows.map(r=>[r.id,r]));
    const output:Edge[]=[];
    const keys=new Set<string>();
    const add=(id:number,target:number,relation:string,via:number)=>{
      const key=`${id}-${target}`;
      if(keys.has(key))return;
      const stroke=relation==="observed order"||via?"var(--flow-order, #8993a5)":"var(--flow-link, #627ad1)";
      keys.add(key);output.push({id:key,source:String(id),target:String(target),
        markerEnd:{type:MarkerType.ArrowClosed,color:theme==="dark" ? stroke : undefined},style:{stroke,
          strokeWidth:2,...(relation==="observed order"||via?{strokeDasharray:"5 5"}:{})},
        data:{relation,via,order:relation==="observed order"||via>0}});
    };
    if(!allLinks) {
      // Event IDs are assigned in capture order, so parents have already been visited.
      const nearest=new Map<number,{id:number;via:number}>();
      for(const r of rows) {
        let best:{id:number;via:number;relation:string}|undefined;
        for(const p of r.parents) {
          const candidate=nearest.get(p.id);
          if(candidate&&(!best||candidate.via<best.via))best={...candidate,relation:p.relation};
        }
        if(shown.has(r.id)) {
          if(best)add(best.id,r.id,best.relation,best.via);
          nearest.set(r.id,{id:r.id,via:0});
        } else if(best)nearest.set(r.id,{id:best.id,via:best.via+1});
      }
      return output;
    }
    for(const row of visible) {
      const parents=(r:FlowEvent)=>r.parents;
      const queue=parents(row).map(p=>({...p,via:0}));
      const seen=new Set<number>([row.id]);
      for(let i=0;i<queue.length;i++) {
        const {id,relation,via}=queue[i];
        if(seen.has(id))continue;
        seen.add(id);
        if(shown.has(id)) {
          add(id,row.id,relation,via);
        } else {
          const parent=byId.get(id);
          if(parent)for(const p of parents(parent))queue.push({id:p.id,relation,via:via+1});
        }
      }
    }
    return output;
  // Payload revisions do not change graph connections.
  },[topologyKey,allLinks,theme]);
  useEffect(()=>{
    setNodes(previous=>{
      const existing=new Map(previous.map(n=>[n.id,n]));
      return visible.map((r,i)=>{
        const id=String(r.id), old=existing.get(id), isSelected=selected?.node===r.id;
        const position=positions.current.get(id)??{x:laneX(r),y:i*ROW_HEIGHT};
        if(old&&old.data.row===r&&old.selected===isSelected&&old.position.x===position.x&&old.position.y===position.y)return old;
        return {id,type:"event",data:{row:r},position,width:230,height:CARD_HEIGHT,selected:isSelected,draggable:true};
      });
    });
  },[visible,selected,setNodes]);
  const lastVisible=visible[visible.length-1]?.id;
  useEffect(()=>{
    if(fullscreen===wasFullscreen.current)return;
    wasFullscreen.current=fullscreen;
    let inner=0;
    const frame=requestAnimationFrame(()=>{inner=requestAnimationFrame(()=>{
      if(!fullscreen) {
        if(savedViewport.current)void instance.current?.setViewport(savedViewport.current,{duration:0});
        return;
      }
      const index=selected?.node?visible.findIndex(r=>r.id===selected.node):visible.length-1;
      const row=visible[index];if(!row)return;
      const p=positions.current.get(String(row.id))??{x:laneX(row),y:index*ROW_HEIGHT};
      void instance.current?.setCenter(p.x+115,p.y+CARD_HEIGHT/2,{zoom:0.85,duration:0});
    });});
    return ()=>{cancelAnimationFrame(frame);cancelAnimationFrame(inner);};
  },[fullscreen]);
  useEffect(()=>{
    if(follow&&initialized&&visible.length&&instance.current) {
      const r=visible[visible.length-1], p=positions.current.get(String(r.id))??{
        x:laneX(r),y:(visible.length-1)*ROW_HEIGHT};
      const center=(canvas.current?.clientWidth??0)>=760?495:p.x+115;
      instance.current.setCenter(center,p.y+CARD_HEIGHT/2,{zoom:0.72,duration:0});
    }
  // A growing message updates its card without moving the viewport.
  },[lastVisible,follow,initialized, categories,excluded,deferredSearch,focus,experimentsCollapsed,inspectorCollapsed]);
  useEffect(()=>{if(detail.current)detail.current.scrollTop=0;},[selected]);
  useEffect(()=>{
    if(!focus)return;
    const close=(e:KeyboardEvent)=>{if(e.key==="Escape")setFocus(false);};
    window.addEventListener("keydown",close);
    return ()=>window.removeEventListener("keydown",close);
  },[focus]);
  const current=selected?.node?visible.find(r=>r.id===selected.node):undefined;
  const edge=selected?.edge?edges.find(e=>e.id===selected.edge):undefined;
  const from=edge?rows.find(r=>String(r.id)===edge.source):undefined;
  const to=edge?rows.find(r=>String(r.id)===edge.target):undefined;
  useEffect(()=>{
    if(selected&&!current&&!edge)setSelected(null);
  },[selected,current,edge]);
  const selectedIndex=current?visible.findIndex(r=>r.id===current.id):-1;
  const stateDiff=useMemo(()=>{
    if(!current||current.kind!=="graph_values")return null;
    const prior=[...rows].reverse().find(r=>r.id<current.id&&r.kind==="graph_values"&&r.scope===current.scope);
    if(!prior)return null;
    const a=prior.payload as Record<string,unknown>, b=current.payload as Record<string,unknown>;
    if(!a||!b||typeof a!=="object"||typeof b!=="object")return null;
    return [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]))
      .map(k=>({field:k,before:a[k]??null,after:b[k]??null}));
  },[current,rows]);
  const navigate=(index:number)=>{
    const r=visible[index];if(!r)return;
    setFollow(false);setSelected({node:r.id});
    const p=positions.current.get(String(r.id))??{x:laneX(r),y:index*ROW_HEIGHT};
    instance.current?.setCenter(p.x+115,p.y+CARD_HEIGHT/2,{zoom:0.85,duration:0});
  };
  const exportMermaid=()=>{
    const clean=(s:string)=>s.replace(/["\[\]{}<>\n\r]/g," ");
    return ["flowchart TD",...rows.map(r=>`  n${r.id}["#${r.id} ${clean(title(r.kind))}"]`),
      ...rows.flatMap(r=>r.parents.map(p=>`  n${p.id} -->|${clean(p.relation)}| n${r.id}`))].join("\n");
  };
  return <div ref={root} className={"execution-graph"+(focus?" focus-mode":"")+(fullscreen?" fullscreen-mode":"")+(experimentsCollapsed?" experiments-collapsed":"")}
    role={fullscreen?"dialog":undefined} aria-modal={fullscreen?true:undefined} aria-label={fullscreen?"Full-screen execution graph":undefined}
    style={{"--inspector-size":inspectorSize+"%"} as React.CSSProperties}>
    <div ref={workbench} className={"flow-workbench"+(inspectorCollapsed?" inspector-collapsed":"")}>
    <div className="flow-main">
    <div className="flow-heading"><div className="heading-line"><h3>{archived?"Saved event timeline":"Live event timeline"}</h3><Info topic={help} onOpen={onHelp}/></div>
      <div className="flow-heading-actions">
        {!focus&&!fullscreen&&<button className="outline-button" aria-expanded={!experimentsCollapsed} onClick={onToggleExperiments}>
          {experimentsCollapsed?"Show experiments":"Hide experiments"}</button>}
        <button className="outline-button" aria-expanded={!inspectorCollapsed} aria-controls="flow-inspector"
          onClick={()=>setInspectorCollapsed(v=>!v)}>{inspectorCollapsed?"Show inspector":"Hide inspector"}</button>
        {!fullscreen&&<button className="outline-button" aria-pressed={focus} onClick={()=>setFocus(v=>!v)}>{focus?"Exit focus mode":"Focus mode"}</button>}
        <button ref={fullscreenButton} className="outline-button" aria-pressed={fullscreen}
          onClick={fullscreen?exitFullscreen:enterFullscreen}>{fullscreen?"Exit full screen":"Full screen"}</button>
      </div></div>
    <p className="muted flow-description">Follow information through the runtime. Select a card or arrow to inspect its input, output and attribution.</p>
    <div className="flow-toolbar">
      <input aria-label="Search graph events" placeholder="Search events or actors" value={search} onChange={e=>setSearch(e.target.value)}/>
      <input aria-label="Event ID" placeholder="Event ID" type="number" min="1" value={jumpId} onChange={e=>setJumpId(e.target.value)}/>
      <button className="outline-button" disabled={!visible.some(r=>r.id===Number(jumpId))}
        onClick={()=>navigate(visible.findIndex(r=>r.id===Number(jumpId)))}>Jump</button>
      <label><input type="checkbox" checked={follow} onChange={e=>setFollow(e.target.checked)}/> Follow live</label>
      <label><input type="checkbox" checked={allLinks} onChange={e=>setAllLinks(e.target.checked)}/> All links</label>
      {fullscreen&&<button className="outline-button" aria-expanded={fullscreenFilters}
        onClick={()=>setFullscreenFilters(v=>!v)}>{fullscreenFilters?"Hide filters":"Filters"}</button>}
      <button className="outline-button" onClick={()=>{setFollow(false);instance.current?.fitView({padding:0.15,duration:0});}}>Fit view</button>
      <button className="outline-button" onClick={()=>{setFollow(false);positions.current.clear();setNodes(visible.map((r,i)=>({id:String(r.id),type:"event",data:{row:r},width:230,height:CARD_HEIGHT,position:{x:laneX(r),y:i*ROW_HEIGHT}})));}}>Reset positions</button>
      <button className="outline-button" disabled={!rows.length} onClick={()=>save("execution-flow.json",JSON.stringify(rows,null,2),"application/json")}>JSON</button>
      <button className="outline-button" disabled={!nodes.length} onClick={()=>save("execution-flow.svg",svg(nodes,edges),"image/svg+xml")}>SVG</button>
      <button className="outline-button" disabled={!rows.length} onClick={()=>save("execution-flow.mmd",exportMermaid(),"text/plain")}>Mermaid</button>
    </div>
    {(!fullscreen||fullscreenFilters)&&<div className="flow-filter-bar">
      <div className="flow-filter-heading"><strong>Event filters</strong>
        <button onClick={()=>{setCategories([...lanes]);setExcluded([]);}}>Select all</button>
        <button onClick={()=>setCategories([])}>Clear</button>
        <button onClick={()=>{setCategories(["middleware","tools"]);setExcluded([]);}}>Middleware + tools</button>
      </div>
      <div className="flow-chips" aria-label="Event categories">
        {lanes.map(l=><button key={l} className={"flow-chip "+(categories.includes(l)?"chosen":"")}
          aria-pressed={categories.includes(l)} onClick={()=>toggleCategory(l)}>
          <i style={{background:colors[l]}}/>{l} <small>{counts[l]??0}</small>
        </button>)}
      </div>
      <div className="flow-toolbar">
        <label>From ms <input type="number" min="0" value={minTime} onChange={e=>setMinTime(e.target.value)}/></label>
        <label>To ms <input type="number" min="0" value={maxTime} onChange={e=>setMaxTime(e.target.value)}/></label>
        <input aria-label="Filter preset name" placeholder="Filter preset name" value={presetName} onChange={e=>setPresetName(e.target.value)}/>
        <button className="outline-button" disabled={!presetName.trim()} onClick={()=>{
          const next={...presets,[presetName.trim()]:{categories,excluded,search,minTime,maxTime}};setPresets(next);
          try {localStorage.setItem("deep-agents-graph-filters",JSON.stringify(next));}catch{/* Storage may be unavailable. */}
        }}>Save filters</button>
        <select aria-label="Load filter preset" value="" onChange={e=>{const p=presets[e.target.value];if(!p)return;
          setCategories(p.categories);setExcluded(p.excluded);setSearch(p.search);setMinTime(p.minTime);setMaxTime(p.maxTime);setPresetName(e.target.value);}}>
          <option value="">Load filters</option>{Object.keys(presets).sort().map(n=><option key={n} value={n}>{n}</option>)}</select>
        <button className="outline-button" disabled={!presets[presetName]} onClick={()=>{const next={...presets};delete next[presetName];setPresets(next);
          try {localStorage.setItem("deep-agents-graph-filters",JSON.stringify(next));}catch{/* Storage may be unavailable. */}}}>Delete preset</button>
      </div>
      <details className="flow-kind-filter"><summary>Choose specific event types</summary>
        <div className="flow-kind-groups">{lanes.filter(c=>categories.includes(c)).map(c=>
          <fieldset key={c}><legend>{c}</legend><div className="flow-kind-actions">
            <button onClick={()=>setGroupKinds(c,true)}>All</button><button onClick={()=>setGroupKinds(c,false)}>None</button></div>
            {[...(kinds[c]??[])].map(k=><label key={k}><input type="checkbox"
              checked={!excluded.includes(kindKey(c,k))} onChange={()=>toggleKind(c,k)}/>{k}</label>)}
          </fieldset>)}</div>
        {!categories.length&&<p className="muted">Select a category to choose its event types.</p>}
      </details>
      <div className="flow-filter-note">{visible.length} / {rows.length} events · Dashed links show order or hidden events</div>
    </div>}
    {archived&&rows.length>0&&!rows[0].run_id&&<p className="muted">Older recording. Parallel task links may be inaccurate. Run the experiment again to capture corrected links.</p>}
    {loadError&&<p role="alert">{loadError}</p>}
    {!loadError&&!rows.length&&<p className="muted">{run?"Waiting for runtime events.":"Run an agent to populate the live graph."}</p>}
    <div ref={canvas} className="graph graph-canvas flow-canvas"><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes}
      onlyRenderVisibleElements={nodes.length>150}
      onInit={i=>{instance.current=i;setInitialized(true);}} onNodesChange={onNodesChange} colorMode={theme}
      onNodeClick={(_,n)=>{setFollow(false);setInspectorCollapsed(false);setSelected({node:Number(n.id)});}}
      onEdgeClick={(_,e)=>{setFollow(false);setInspectorCollapsed(false);setSelected({edge:e.id});}}
      onMoveStart={e=>{if(e)setFollow(false);}} onNodeDragStart={()=>setFollow(false)}
      onNodeDrag={(_,n)=>positions.current.set(n.id,n.position)} onNodeDragStop={(_,n)=>positions.current.set(n.id,n.position)}
      deleteKeyCode={null} defaultViewport={{x:24,y:24,zoom:0.85}}>
      <Background/><Controls showInteractive={false}/></ReactFlow></div>
    </div>
    {fullscreen&&!inspectorCollapsed&&<div className="flow-splitter" role="separator" tabIndex={0}
      aria-label="Resize graph inspector" aria-orientation={narrow?"horizontal":"vertical"}
      aria-valuemin={25} aria-valuemax={60} aria-valuenow={Math.round(inspectorSize)}
      onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);}}
      onPointerMove={e=>{
        if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
        const rect=workbench.current?.getBoundingClientRect();if(!rect)return;
        resizeInspector(narrow?(rect.bottom-e.clientY)/rect.height*100:(rect.right-e.clientX)/rect.width*100);
      }}
      onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}
      onKeyDown={e=>{
        if(["ArrowLeft","ArrowUp"].includes(e.key)) {e.preventDefault();resizeInspector(inspectorSize+2);}
        if(["ArrowRight","ArrowDown"].includes(e.key)) {e.preventDefault();resizeInspector(inspectorSize-2);}
        if(e.key==="Home"||e.key==="End") {e.preventDefault();resizeInspector(e.key==="Home"?25:60);}
      }}/>}
    <div id="flow-inspector" className="payload flow-detail" ref={detail} hidden={inspectorCollapsed}>
      <div className="flow-detail-heading"><strong>Inspector</strong><div>
        <button disabled={selectedIndex<=0} onClick={()=>navigate(selectedIndex-1)} aria-label="Previous visible event">‹</button>
        <button disabled={selectedIndex<0||selectedIndex>=visible.length-1} onClick={()=>navigate(selectedIndex+1)} aria-label="Next visible event">›</button>
        <button disabled={!selected} onClick={()=>setSelected(null)} aria-label="Clear selection">×</button>
        <button onClick={()=>setInspectorCollapsed(true)} aria-label="Collapse inspector">−</button>
      </div></div>
      {run&&<small className="run-identity">{archived?"Saved run":"Run"} <code>{run}</code><br/>Thread <code>{thread}</code></small>}
      {current?<><span className="eyebrow">EVENT #{current.id}</span><h3>{eventTitle(current)}</h3>
        <p><strong>{current.source}</strong> → <strong>{current.target}</strong></p><p>{current.trigger}</p>
        <p>Scope {current.scope} · Step {current.step??"unknown"} · {current.ms} ms</p>
        {stateDiff&&<details><summary>Changes since previous state snapshot ({stateDiff.length})</summary>
          <pre>{JSON.stringify(stateDiff,null,2)}</pre></details>}
        {current.tool_call_id&&<p>Tool call <code>{current.tool_call_id}</code></p>}
        {current.task_id&&<small className="run-identity">Task <code>{current.task_id}</code></small>}
        <PayloadView key={current.id} row={current}/>
        <details><summary>Runtime context and IDs</summary><pre>{JSON.stringify({...current,payload:undefined},null,2)}</pre></details>
      </>:edge?<><span className="eyebrow">CONNECTION</span><h3>#{from?.id} → #{to?.id}</h3>
        <p>{String(edge.data?.relation)}{edge.data?.via? ` · ${edge.data.via} hidden events`:""}</p>
        <details open><summary>Source payload</summary><pre>{JSON.stringify(from?.payload,null,2)}</pre></details>
        <details><summary>Destination payload</summary><pre>{JSON.stringify(to?.payload,null,2)}</pre></details>
      </>:<p>Select an event or connection to inspect the information flow.</p>}
    </div>
    </div>
  </div>;
}
