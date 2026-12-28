import React, { useState } from "react";
import { guides, groups } from "./catalog";
import { topics } from "./help";
import { Icon, type HelpTopic } from "./ui";

export function experimentTopic(id:string):HelpTopic {
  const g=guides[id];
  return {title:g.title, summary:g.about, details:[g.watch,g.mcp?"Start run_mcp_server.py before building this experiment.":"Build the agent, then send the suggested message."], example:g.prompt};
}
export function Documentation({onBack}:{onBack:()=>void}) {
  const [query,setQuery]=useState("");
  const [active,setActive]=useState("workspace");
  const sections:Record<string,Record<string,HelpTopic>>={
    "Getting started":Object.fromEntries(Object.entries(topics).filter(([k])=>["workspace","configure","run","inspect","build","clear","thread","message","tracing"].includes(k))),
    "Model providers":Object.fromEntries(Object.entries(topics).filter(([k])=>["model_profile","model_name","model_description","provider","scripted","gemini","azure","azure_endpoint","azure_deployment","azure_auth","api_key","azure_api_style","azure_api_version","azure_send_temperature","model"].includes(k))),
    "Configuration":Object.fromEntries(Object.entries(topics).filter(([k])=>["temperature","max_tokens","recursion_limit","backend","system_prompt","structured","subagents","compiled","approvals","memory","skills","local","mcp","observe","retry","filter","summarize"].includes(k))),
    "Inspection views":Object.fromEntries(Object.entries(topics).filter(([k])=>["Timeline","Deep trace","Graph","State","Middleware","MCP","Checkpoints","Approvals","Sources","Inventory"].includes(k))),
    ...Object.fromEntries(groups.map(group=>[group,Object.fromEntries(Object.entries(guides).filter(([,g])=>g.group===group).map(([id])=>["experiment:"+id,experimentTopic(id)]))]))
  };
  const all=Object.assign({},...Object.values(sections)) as Record<string,HelpTopic>;
  const current=all[active]??topics.workspace;
  return <div className="docs-layout">
    <aside className="docs-nav"><button className="text-button" onClick={onBack}><Icon name="chevron" className="back-icon" size={16}/> Back to workspace</button>
      <h2>Documentation</h2><div className="search-box"><Icon name="search" size={17}/><input aria-label="Search documentation" placeholder="Search topics" value={query} onChange={e=>setQuery(e.target.value)}/></div>
      {Object.entries(sections).map(([name,entries])=>{
        const matches=Object.entries(entries).filter(([,v])=>(v.title+" "+v.summary).toLowerCase().includes(query.toLowerCase()));
        return matches.length>0&&<div className="docs-group" key={name}><h3>{name}</h3>{matches.map(([id,t])=><button key={id} className={active===id?"doc-active":""} onClick={()=>setActive(id)}>{t.title}</button>)}</div>;
      })}
    </aside>
    <main className="docs-content"><div className="breadcrumb"><Icon name="book" size={16}/> Reference library</div>
      <h1>{current.title}</h1><p className="lead">{current.summary}</p>
      <div className="doc-article">{current.details?.map((d,i)=><p key={i}>{d}</p>)}
        {current.example&&<div className="callout"><strong>Example</strong><p>{current.example}</p></div>}
      </div>
      <p className="muted">For implementation details, API routes and troubleshooting, see <code>docs/frontend_guide.md</code> in the project.</p>
      <p className="muted">For trace scope, event formats and privacy guidance, see <code>docs/deep_tracing.md</code>.</p>
    </main>
  </div>;
}
