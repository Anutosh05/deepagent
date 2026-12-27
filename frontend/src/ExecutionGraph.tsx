import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlow, Background, Controls, Handle, Position, MarkerType, useNodesState,
  type Node, type Edge, type ReactFlowInstance, type NodeProps } from "@xyflow/react";
import type { EventRow } from "./catalog";
import { Info, type HelpTopic } from "./ui";

type FlowEvent = {
  id:number; kind:string; category:string; source:string; target:string; trigger:string;
  namespace:string[]; scope:string; node?:string; step?:number; ms:number;
  call_id?:string; tool_call_id?:string; task_id?:string;
  parents:{id:number; relation:string}[]; context:unknown; payload:unknown; complete?:boolean;
};
const lanes = ["graph","middleware","model","tools","messages","state","memory","runtime"];
const colors:Record<string,string> = {graph:"#6479ca",middleware:"#a36ac7",model:"#397fc4",
  tools:"#c07b36",messages:"#299b86",state:"#667c94",memory:"#ac668c",runtime:"#777c89"};
const column:Record<string,number> = {graph:0,runtime:0,middleware:1,model:2,tools:2,messages:3,state:3,memory:3};
const help:HelpTopic = {title:"Live execution graph",summary:"Each card is an observed runtime event. Select a card or connection to inspect its data.",
  details:["Solid connections correlate a task, invocation or tool call. Dashed connections show observed order when the runtime supplies no causal ID.",
    "The graph includes streamed messages as one updating card per message. Middleware cards show the hook input and return value.",
    "SDK graph tasks, state, checkpoints and custom events are included when emitted. Internal operations without runtime instrumentation are not observable here."]};
const title = (s:string) => s.replace(/^(graph_|middleware_)/,"").replaceAll("_"," ");
const short = (s:string,n=36) => s.length>n?s.slice(0,n-1)+"…":s;
const eventTitle = (r:FlowEvent) => {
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

export function ExecutionGraph({events,run,busy,theme,onHelp}:{events:EventRow[];run:string;busy:boolean;theme:"light"|"dark";onHelp:(t:HelpTopic)=>void}) {
  const [history,setHistory]=useState<FlowEvent[]>([]);
  const [category,setCategory]=useState("all"),[search,setSearch]=useState("");
  const [follow,setFollow]=useState(true);
  const [allLinks,setAllLinks]=useState(false);
  const [selected,setSelected]=useState<{node?:number;edge?:string}|null>(null);
  const [nodes,setNodes,onNodesChange]=useNodesState<Node>([]);
  const positions=useRef(new Map<string,{x:number;y:number}>());
  const instance=useRef<ReactFlowInstance|null>(null);
  const [initialized,setInitialized]=useState(false);
  useEffect(()=>{
    setHistory([]);setSelected(null);positions.current.clear();
  },[run]);
  useEffect(()=>{
    if(!run)return;
    const controller=new AbortController();
    async function load() {
      let after=0;const result:FlowEvent[]=[];
      try {
        do {
          const response=await fetch(`/api/runs/${run}/flow?after=${after}&limit=500`,{signal:controller.signal});
          if(!response.ok)return;
          const page=await response.json() as {events:FlowEvent[];next_after:number;has_more:boolean};
          result.push(...page.events);
          if(!page.has_more||page.next_after<=after)break;
          after=page.next_after;
        } while(!controller.signal.aborted);
        if(!controller.signal.aborted)setHistory(result);
      } catch { /* Live events remain available if history cannot be loaded. */ }
    }
    void load();
    return ()=>controller.abort();
  },[run,busy]);
  const rows=useMemo(()=>{
    const map=new Map<number,FlowEvent>(history.map(r=>[r.id,r]));
    for(const e of events) if(e.type==="flow") {const r=e.data as FlowEvent;map.set(r.id,r);}
    return [...map.values()].sort((a,b)=>a.id-b.id);
  },[history,events]);
  const visible=useMemo(()=>rows.filter(r=>(category==="all"||r.category===category)&&
    (!search||[r.kind,r.source,r.target,r.scope,r.node,r.trigger].join(" ").toLowerCase().includes(search.toLowerCase()))),[rows,category,search]);
  const edges=useMemo(()=>{
    const shown=new Set(visible.map(r=>r.id)), byId=new Map(rows.map(r=>[r.id,r]));
    const output:Edge[]=[];
    const keys=new Set<string>();
    for(const row of visible) {
      const visit=(id:number,relation:string,via:number,seen:Set<number>)=>{
        if(seen.has(id))return;
        if(shown.has(id)) {
          const key=`${id}-${row.id}`;
          if(!keys.has(key)) {keys.add(key);output.push({id:key,source:String(id),target:String(row.id),
            markerEnd:{type:MarkerType.ArrowClosed},style:{stroke:relation==="observed order"||via?"#8993a5":"#627ad1",
              strokeWidth:2,...(relation==="observed order"||via?{strokeDasharray:"5 5"}:{})},
            data:{relation,via,order:relation==="observed order"||via>0}});}
        } else {
          const parent=byId.get(id);if(parent)for(const p of parent.parents)visit(p.id,p.relation,via+1,new Set([...seen,id]));
        }
      };
      for(const p of (allLinks?row.parents:row.parents.slice(0,1)))visit(p.id,p.relation,0,new Set([row.id]));
    }
    return output;
  },[visible,rows,allLinks]);
  useEffect(()=>{
    setNodes(visible.map((r,i)=>({id:String(r.id),type:"event",data:{row:r},
      position:positions.current.get(String(r.id))??{x:laneX(r),y:i*ROW_HEIGHT},
      selected:selected?.node===r.id,draggable:true})));
  },[visible,selected,setNodes]);
  useEffect(()=>{
    if(follow&&initialized&&visible.length&&instance.current) {
      const r=visible[visible.length-1], p=positions.current.get(String(r.id))??{
        x:laneX(r),y:(visible.length-1)*ROW_HEIGHT};
      instance.current.setCenter(495,p.y+CARD_HEIGHT/2,{zoom:0.72,duration:0});
    }
  },[visible,follow,initialized]);
  const current=selected?.node?rows.find(r=>r.id===selected.node):undefined;
  const edge=selected?.edge?edges.find(e=>e.id===selected.edge):undefined;
  const from=edge?rows.find(r=>String(r.id)===edge.source):undefined;
  const to=edge?rows.find(r=>String(r.id)===edge.target):undefined;
  const exportMermaid=()=>{
    const clean=(s:string)=>s.replace(/["\[\]{}<>\n\r]/g," ");
    return ["flowchart TD",...rows.map(r=>`  n${r.id}["#${r.id} ${clean(title(r.kind))}"]`),
      ...rows.flatMap(r=>r.parents.map(p=>`  n${p.id} -->|${clean(p.relation)}| n${r.id}`))].join("\n");
  };
  return <div className="execution-graph">
    <div className="heading-line"><h3>Live event timeline</h3><Info topic={help} onOpen={onHelp}/></div>
    <p className="muted">Follow information through the runtime. Select a card or arrow to inspect its input, output and attribution.</p>
    <div className="flow-toolbar">
      <label>Show <select value={category} onChange={e=>setCategory(e.target.value)}><option value="all">All event types</option>
        {lanes.map(l=><option key={l} value={l}>{l}</option>)}</select></label>
      <input aria-label="Search graph events" placeholder="Search events or actors" value={search} onChange={e=>setSearch(e.target.value)}/>
      <label><input type="checkbox" checked={follow} onChange={e=>setFollow(e.target.checked)}/> Follow live</label>
      <label><input type="checkbox" checked={allLinks} onChange={e=>setAllLinks(e.target.checked)}/> All links</label>
      <button className="outline-button" onClick={()=>instance.current?.fitView({padding:0.15,duration:0})}>Fit view</button>
      <button className="outline-button" onClick={()=>{positions.current.clear();setNodes(visible.map((r,i)=>({id:String(r.id),type:"event",data:{row:r},position:{x:laneX(r),y:i*ROW_HEIGHT}})));}}>Reset positions</button>
      <button className="outline-button" disabled={!rows.length} onClick={()=>save("execution-flow.json",JSON.stringify(rows,null,2),"application/json")}>JSON</button>
      <button className="outline-button" disabled={!nodes.length} onClick={()=>save("execution-flow.svg",svg(nodes,edges),"image/svg+xml")}>SVG</button>
      <button className="outline-button" disabled={!rows.length} onClick={()=>save("execution-flow.mmd",exportMermaid(),"text/plain")}>Mermaid</button>
    </div>
    <div className="flow-legend">{lanes.map(l=><span key={l}><i style={{background:colors[l]}}/>{l}</span>)}
      <span>· Primary links shown by default. Dashed edges indicate order or hidden events.</span><span>{visible.length} / {rows.length} events</span></div>
    {!rows.length&&<p className="muted">{run?"Waiting for runtime events.":"Run an agent to populate the live graph."}</p>}
    <div className="graph graph-canvas flow-canvas"><ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes}
      onInit={i=>{instance.current=i;setInitialized(true);}} onNodesChange={onNodesChange} colorMode={theme}
      onNodeClick={(_,n)=>setSelected({node:Number(n.id)})} onEdgeClick={(_,e)=>setSelected({edge:e.id})}
      onMoveStart={e=>{if(e)setFollow(false);}} onNodeDragStart={()=>setFollow(false)} onNodeDragStop={(_,n)=>positions.current.set(n.id,n.position)}
      onPaneClick={()=>setSelected(null)} deleteKeyCode={null} defaultViewport={{x:24,y:24,zoom:0.85}}>
      <Background/><Controls showInteractive={false}/></ReactFlow></div>
    <div className="payload flow-detail">
      {current?<><span className="eyebrow">EVENT #{current.id}</span><h3>{eventTitle(current)}</h3>
        <p><strong>{current.source}</strong> → <strong>{current.target}</strong></p><p>{current.trigger}</p>
        <p>Scope {current.scope} · Step {current.step??"unknown"} · {current.ms} ms</p>
        <PayloadView row={current}/>
        <details><summary>Runtime context and IDs</summary><pre>{JSON.stringify({...current,payload:undefined},null,2)}</pre></details>
      </>:edge?<><span className="eyebrow">CONNECTION</span><h3>#{from?.id} → #{to?.id}</h3>
        <p>{String(edge.data?.relation)}{edge.data?.via? ` · ${edge.data.via} hidden events`:""}</p>
        <details open><summary>Source payload</summary><pre>{JSON.stringify(from?.payload,null,2)}</pre></details>
        <details><summary>Destination payload</summary><pre>{JSON.stringify(to?.payload,null,2)}</pre></details>
      </>:<p>Select an event or connection to inspect the information flow.</p>}
    </div>
  </div>;
}
