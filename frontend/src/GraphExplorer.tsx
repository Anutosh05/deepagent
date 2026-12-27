import React, { useMemo, useRef, useState, useEffect } from "react";
import { ReactFlow, Background, Controls, MarkerType, useNodesState, type Node, type Edge } from "@xyflow/react";
import type { Graph } from "./catalog";
import { Info, type HelpTopic } from "./ui";

const help:HelpTopic={title:"Graph explorer",summary:"Drag nodes to arrange the graph. Select a node to inspect its connections.",details:["The simplified view collapses middleware paths. Enable all nodes to see the exact compiled graph. Conditional paths are marked on the edges."]};
const label=(id:string)=>id==="__start__"?"Start":id==="__end__"?"End":id;
const middleware=(id:string)=>/Middleware|\.(before|after|wrap)_/.test(id);

function paths(graph:Graph, full:boolean) {
  const ids=graph.nodes.filter(id=>full||!middleware(id));
  const visible=new Set(ids);
  const edges:{source:string;target:string;conditional:boolean;via:string[]}[]=[];
  for(const source of ids) {
    const visit=(at:string,via:string[],conditional:boolean,seen:Set<string>)=>{
      for(const edge of graph.edges.filter(e=>e.source===at)) {
        const cond=conditional||edge.conditional;
        if(visible.has(edge.target)) {
          // Lifecycle hooks can route back to the same node. Show those in the full view.
          if(full||source!==edge.target||!via.length) edges.push({source,target:edge.target,conditional:cond,via});
        } else if(!seen.has(edge.target)) {
          visit(edge.target,[...via,edge.target],cond,new Set([...seen,edge.target]));
        }
      }
    };
    visit(source,[],false,new Set([source]));
  }
  return {ids,edges};
}

function positions(ids:string[], edges:{source:string;target:string}[]) {
  const depth=new Map<string,number>();
  const start=ids.includes("__start__")?"__start__":ids[0];
  if(start) depth.set(start,0);
  const queue=start?[start]:[];
  for(let i=0;i<queue.length;i++) for(const e of edges.filter(e=>e.source===queue[i])) {
    if(!depth.has(e.target)) {depth.set(e.target,(depth.get(queue[i])??0)+1);queue.push(e.target);}
  }
  const levels=new Map<number,string[]>();
  for(const id of ids) {const d=depth.get(id)??0;levels.set(d,[...(levels.get(d)??[]),id]);}
  const result:Record<string,{x:number;y:number}>={};
  for(const [d,row] of levels) row.forEach((id,i)=>{result[id]={x:(i-(row.length-1)/2)*260,y:d*135};});
  return result;
}

function download(name:string,body:string,type:string) {
  const url=URL.createObjectURL(new Blob([body],{type}));
  const a=document.createElement("a");a.href=url;a.download=name;a.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const escapeXml=(s:string)=>s.replace(/[<>&"']/g,c=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&apos;"}[c]??c));

function svgGraph(nodes:Node[],edges:Edge[]) {
  const xs=nodes.map(n=>n.position.x),ys=nodes.map(n=>n.position.y);
  const x=Math.min(...xs)-130,y=Math.min(...ys)-40,w=Math.max(...xs)-x+310,h=Math.max(...ys)-y+90;
  const lines=edges.map(e=>{
    const a=nodes.find(n=>n.id===e.source),b=nodes.find(n=>n.id===e.target);if(!a||!b)return "";
    const down=b.position.y>a.position.y, ax=a.position.x+90, bx=b.position.x+90;
    const ay=a.position.y+(down?44:0), by=b.position.y+(down?0:44);
    const path=down?`M ${ax} ${ay} C ${ax} ${(ay+by)/2}, ${bx} ${(ay+by)/2}, ${bx} ${by}`:
      `M ${ax} ${ay} C ${ax+125} ${ay-45}, ${bx+125} ${by+45}, ${bx} ${by}`;
    return `<path d="${path}" stroke="#777" fill="none" marker-end="url(#arrow)" ${e.label?'stroke-dasharray="5 4"':""}/>`;
  }).join("");
  const boxes=nodes.map(n=>`<g><rect x="${n.position.x}" y="${n.position.y}" width="180" height="44" rx="8" fill="#eeeefe" stroke="#6960af"/><text x="${n.position.x+90}" y="${n.position.y+27}" text-anchor="middle" font-size="12" fill="#24213e">${escapeXml(label(n.id))}</text></g>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" font-family="Arial"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#777"/></marker></defs>${lines}${boxes}</svg>`;
}

export function GraphExplorer({graph,theme,onHelp}:{graph:Graph|null;theme:"light"|"dark";onHelp:(t:HelpTopic)=>void}) {
  const [full,setFull]=useState(false),[selected,setSelected]=useState<string|null>(null);
  const saved=useRef<Record<string,{x:number;y:number}>>({});
  const topology=useMemo(()=>graph?paths(graph,full):{ids:[],edges:[]},[graph,full]);
  const initial=useMemo(()=>{
    const pos=positions(topology.ids,topology.edges);
    return topology.ids.map(id=>({id,data:{label:label(id)},position:saved.current[`${full}:${id}`]??pos[id],
      style:{width:180,height:44,fontSize:12,overflow:"hidden"}} as Node));
  },[topology,full]);
  const [nodes,setNodes,onNodesChange]=useNodesState(initial);
  useEffect(()=>{setNodes(initial);setSelected(null);},[initial,setNodes]);
  const edges:Edge[]=topology.edges.map((e,i)=>({id:String(i),source:e.source,target:e.target,
    label:e.conditional?"conditional":undefined,markerEnd:{type:MarkerType.ArrowClosed},
    style:e.conditional?{strokeDasharray:"5 4"}:undefined}));
  if(!graph) return <p>Build an agent to view its graph.</p>;
  const detail=selected?graph.node_details?.[selected]:undefined;
  return <div className="graph-explorer">
    <div className="heading-line"><h3>Graph explorer</h3><Info topic={help} onOpen={onHelp}/></div>
    <p className="muted">Drag nodes to move them. Select a node for its details. Use the controls to zoom and fit the view.</p>
    <div className="action-buttons graph-actions">
      <label><input type="checkbox" checked={full} onChange={e=>setFull(e.target.checked)}/> Show middleware nodes</label>
      <button className="outline-button" onClick={()=>download("agent-graph.svg",svgGraph(nodes,edges),"image/svg+xml")}>Download SVG</button>
      <button className="outline-button" onClick={()=>download("agent-graph.json",JSON.stringify({graph,nodes,edges,view:full?"full":"simplified"},null,2),"application/json")}>JSON</button>
      <button className="outline-button" onClick={()=>download("agent-graph.mmd",graph.mermaid,"text/plain")}>Mermaid</button>
    </div>
    <div className="graph graph-canvas"><ReactFlow key={String(full)} nodes={nodes} edges={edges} onNodesChange={onNodesChange} deleteKeyCode={null}
      onNodeClick={(_,n)=>setSelected(n.id)} onNodeDragStop={(_,n)=>{saved.current[`${full}:${n.id}`]=n.position;}}
      onPaneClick={()=>setSelected(null)} colorMode={theme} fitView><Background/><Controls showInteractive={false}/></ReactFlow></div>
    <div className="payload graph-detail">{selected? <>
      <strong>{label(selected)}</strong><p>Implementation · {detail?.implementation??"Unavailable until the backend is restarted"}</p>
      {detail?.name&&<p>Runnable · {detail.name}</p>}
      {detail?.file&&<p>Implementation source · {detail.file}{detail.line?`:${detail.line}`:""}</p>}
      <p>{selected==="model"?"Calls the chat model with the current messages and available tools.":selected==="tools"?"Executes requested tools and returns tool messages to the agent.":selected==="__start__"?"Receives the initial graph input.":selected==="__end__"?"Marks graph completion.":middleware(selected)?"Runs an SDK middleware hook at the named lifecycle stage.":"Executes a graph step."}</p>
      <strong>Incoming connections</strong><p>{graph.edges.filter(e=>e.target===selected).map(e=>label(e.source)+(e.conditional?" (conditional)":"")).join(", ")||"None"}</p>
      <strong>Outgoing connections</strong><p>{graph.edges.filter(e=>e.source===selected).map(e=>label(e.target)+(e.conditional?" (conditional)":"")).join(", ")||"None"}</p>
      {!full&&topology.edges.some(e=>e.source===selected&&e.via.length>0)&&<><strong>Collapsed paths</strong>
        {topology.edges.filter(e=>e.source===selected&&e.via.length>0).map((e,i)=><p key={i}>{e.via.map(label).join(" → ")} → {label(e.target)}</p>)}</>}
    </>:<p>Select a node to see its implementation and actual connections.</p>}</div>
  </div>;
}
