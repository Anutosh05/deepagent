import React, { useRef } from "react";
import { type Config } from "./catalog";
import { Field, Icon, Info, type HelpTopic } from "./ui";

export type AgentProfile = {id:string; name:string; description:string; config:Partial<Config>; created_at:string; updated_at:string};

const topic:HelpTopic={title:"Saved agent profiles",summary:"Save a named agent definition in the local workspace.",
  details:["Profiles retain the description, system prompt, the saved model reference, tools and capabilities across backend restarts and Git pulls in this workspace.",
    "API keys are excluded. Manage credentials in Add model. Export a profile to move it to another workspace."]};

export function AgentProfiles({profiles,id,name,description,disabled,onName,onDescription,onLoad,onSave,onDelete,onExport,onImport,onNew,onHelp}:{
  profiles:AgentProfile[]; id:string; name:string; description:string; disabled:boolean;
  onName:(v:string)=>void; onDescription:(v:string)=>void; onLoad:(p:AgentProfile)=>void;
  onSave:()=>void; onDelete:()=>void; onExport:()=>void; onImport:(file:File)=>void; onNew:()=>void; onHelp:(t:HelpTopic)=>void;
}) {
  const input=useRef<HTMLInputElement>(null);
  return <section className="agent-profiles">
    <div className="profile-toolbar">
      <div className="profile-picker"><Icon name="file" size={17}/>
      <select aria-label="Load a saved agent" value={id} disabled={disabled} onChange={e=>{const p=profiles.find(x=>x.id===e.target.value); if(p)onLoad(p); else onNew();}}>
        <option value="">New profile</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
        <Info topic={topic} onOpen={onHelp}/>
      </div>
    <div className="action-buttons">
      <button className="outline-button" disabled={disabled||!name.trim()} onClick={onSave}>{id?"Update profile":"Save profile"}</button>
      {(id||name||description)&&<button className="text-button" disabled={disabled} onClick={onNew}>New profile</button>}
      <details className="profile-menu" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false;}}
        onKeyDown={e=>{if(e.key==="Escape"){e.currentTarget.open=false;e.currentTarget.querySelector("summary")?.focus();}}}>
        <summary aria-label="More profile actions" title="More profile actions">&bull;&bull;&bull;</summary>
        <div onClick={e=>{if((e.target as HTMLElement).closest("button"))e.currentTarget.closest("details")!.open=false;}}>
      <button className="outline-button" disabled={disabled||!id} onClick={onExport}>Export JSON</button>
      <button className="outline-button" disabled={disabled} onClick={()=>input.current?.click()}>Import JSON</button>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={e=>{const file=e.target.files?.[0];if(file)onImport(file);e.target.value="";}}/>
      {id&&<button className="text-button" disabled={disabled} onClick={onDelete}>Delete profile</button>}
        </div>
      </details>
    </div>
    </div>
      <Field label="Agent name" topic={{title:"Agent name",summary:"A unique name for this saved definition."}} onHelp={onHelp}>
        <input value={name} maxLength={100} disabled={disabled} placeholder="e.g. Order support agent" onChange={e=>onName(e.target.value)}/>
      </Field>
      <Field label="Agent description" topic={{title:"Agent description",summary:"Describe the agent's purpose. This is workspace metadata and is not sent to the model."}} onHelp={onHelp}>
        <textarea rows={2} value={description} maxLength={2000} disabled={disabled} placeholder="What does this agent do?" onChange={e=>onDescription(e.target.value)}/>
      </Field>
  </section>;
}
