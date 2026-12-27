import React, { useRef } from "react";
import { type Config } from "./catalog";
import { Field, Icon, Info, type HelpTopic } from "./ui";

export type AgentProfile = {id:string; name:string; description:string; config:Partial<Config>; created_at:string; updated_at:string};

const topic:HelpTopic={title:"Saved agent profiles",summary:"Save a named agent definition in the local workspace.",
  details:["Profiles retain the description, system prompt, model settings, tools and capabilities across backend restarts and Git pulls in this workspace.",
    "API keys are excluded. Enter a provider key again after loading a profile. Export a profile to move it to another workspace."]};

export function AgentProfiles({profiles,id,name,description,disabled,onName,onDescription,onLoad,onSave,onDelete,onExport,onImport,onNew,onHelp}:{
  profiles:AgentProfile[]; id:string; name:string; description:string; disabled:boolean;
  onName:(v:string)=>void; onDescription:(v:string)=>void; onLoad:(p:AgentProfile)=>void;
  onSave:()=>void; onDelete:()=>void; onExport:()=>void; onImport:(file:File)=>void; onNew:()=>void; onHelp:(t:HelpTopic)=>void;
}) {
  const input=useRef<HTMLInputElement>(null);
  return <section className="panel agent-profiles">
    <div className="section-head"><span className="section-icon"><Icon name="file"/></span>
      <div><div className="heading-line"><h2>Saved agent profiles</h2><Info topic={topic} onOpen={onHelp}/></div>
        <p>Keep agent information and settings across restarts and Git pulls.</p></div></div>
    <Field label="Load a saved agent" topic={topic} onHelp={onHelp}>
      <select value={id} disabled={disabled} onChange={e=>{const p=profiles.find(x=>x.id===e.target.value); if(p)onLoad(p); else onNew();}}>
        <option value="">New profile</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </Field>
    <div className="field-grid">
      <Field label="Agent name" topic={{title:"Agent name",summary:"A unique name for this saved definition."}} onHelp={onHelp}>
        <input value={name} maxLength={100} disabled={disabled} placeholder="e.g. Order support agent" onChange={e=>onName(e.target.value)}/>
      </Field>
      <Field label="Agent description" topic={{title:"Agent description",summary:"Describe the agent's purpose. This is workspace metadata and is not sent to the model."}} onHelp={onHelp}>
        <textarea value={description} maxLength={2000} disabled={disabled} placeholder="What does this agent do?" onChange={e=>onDescription(e.target.value)}/>
      </Field>
    </div>
    <div className="action-buttons">
      <button className="primary" disabled={disabled||!name.trim()} onClick={onSave}>{id?"Update profile":"Save profile"}</button>
      <button className="outline-button" disabled={disabled} onClick={onNew}>New profile</button>
      <button className="outline-button" disabled={disabled||!id} onClick={onExport}>Export JSON</button>
      <button className="outline-button" disabled={disabled} onClick={()=>input.current?.click()}>Import JSON</button>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={e=>{const file=e.target.files?.[0];if(file)onImport(file);e.target.value="";}}/>
      {id&&<button className="text-button" disabled={disabled} onClick={onDelete}>Delete profile</button>}
    </div>
    <small>Building with a name also saves the profile. Provider API keys are never saved.</small>
  </section>;
}
