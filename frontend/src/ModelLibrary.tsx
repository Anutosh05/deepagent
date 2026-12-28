import React, {useEffect, useRef, useState} from "react";
import type {Config} from "./catalog";

type Profile={id:string;name:string;description:string;config:Partial<Config>};
const fields:(keyof Config)[]=["mode","model","azure_endpoint","azure_deployment","azure_api_style","azure_auth","azure_api_version","azure_send_temperature","temperature","max_tokens"];
async function request(path:string, method="GET", body?:unknown) {
  const r=await fetch("/api/model-profiles"+path,{method,headers:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
  const data=await r.json();
  if(!r.ok)throw new Error(data.detail||"Request failed");
  return data;
}
export function ModelLibrary({config,onApply}:{config:Config;onApply:(settings:Partial<Config>)=>void}) {
  const [profiles,setProfiles]=useState<Profile[]>([]),[id,setId]=useState(""),[name,setName]=useState("");
  const [prompt,setPrompt]=useState("Hello, briefly introduce yourself.");
  const [result,setResult]=useState(""),[pending,setPending]=useState(false);
  const [query,setQuery]=useState(""),[provider,setProvider]=useState("all");
  const file=useRef<HTMLInputElement>(null);
  const refresh=()=>request("").then(setProfiles).catch(e=>setResult(String(e)));
  useEffect(()=>{void refresh();},[]);
  const selected=profiles.find(p=>p.id===id);
  const settings=()=>Object.fromEntries(fields.map(k=>[k,config[k]]));
  const save=async()=>{setPending(true);try {
    const p:Profile=await request(id?"/"+id:"",id?"PUT":"POST",{name,description:"Saved model settings",config:settings()});
    setId(p.id);await refresh();setResult("Model settings saved. API keys are excluded.");
  } catch(e){setResult(String(e));}finally{setPending(false);}};
  const test=async()=>{setPending(true);try {
    const modelConfig=selected?{...config,...Object.fromEntries(fields.map(k=>[k,selected.config[k]]).filter(([,v])=>v!==undefined)),
      api_key:selected.config.mode===config.mode?config.api_key:""}:config;
    const r=await request("/test","POST",{config:modelConfig,prompt});
    setResult(JSON.stringify(r,null,2));
  }catch(e){setResult(String(e));}finally{setPending(false);}};
  return <section className="panel">
    <h2>Model library</h2>
    <p className="muted">Save the current model settings and reuse them in any agent. Credentials are never saved.</p>
    <div className="field-grid"><input aria-label="Search model profiles" placeholder="Search models" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="Filter models by provider" value={provider} onChange={e=>setProvider(e.target.value)}>
        <option value="all">All providers</option><option value="scripted">Scripted</option><option value="azure">Azure</option><option value="gemini">Gemini</option>
      </select></div>
    <div className="field-grid">
      <label>Saved model <select value={id} onChange={e=>{const p=profiles.find(x=>x.id===e.target.value);setId(e.target.value);setName(p?.name||"");}}>
        <option value="">New model</option>{profiles.filter(p=>(p.name+" "+(p.config.model??"")+" "+(p.config.azure_deployment??"")).toLowerCase().includes(query.toLowerCase())&&(provider==="all"||provider===p.config.mode)).map(p=><option key={p.id} value={p.id}>{p.name} · {p.config.mode}</option>)}</select></label>
      <label>Model profile name <input value={name} maxLength={100} onChange={e=>setName(e.target.value)}/></label>
    </div>
    <div className="action-buttons">
      <button className="outline-button" disabled={!selected||pending} onClick={()=>{if(selected){onApply(Object.fromEntries(fields.map(k=>[k,selected.config[k]]).filter(([,v])=>v!==undefined)));setResult("Model settings applied. Enter credentials if needed.");}}}>Use model in agent</button>
      <button className="primary" disabled={!name.trim()||pending} onClick={()=>void save()}>{id?"Update from current settings":"Save current model"}</button>
      <button className="outline-button" onClick={()=>{setId("");setName("");}}>New</button>
      <button className="outline-button" disabled={!selected||pending} onClick={async()=>{if(!selected)return;setPending(true);try {
        const p:Profile=await request("","POST",{name:selected.name+" copy",description:selected.description,config:selected.config});
        setId(p.id);setName(p.name);await refresh();setResult("Model duplicated.");
      }catch(err){setResult(String(err));}finally{setPending(false);}}}>Duplicate</button>
      <button className="outline-button" disabled={!selected} onClick={()=>{if(!selected)return;const clean=Object.fromEntries(fields.map(k=>[k,selected.config[k]]));
        const url=URL.createObjectURL(new Blob([JSON.stringify({name:selected.name,description:selected.description,config:clean},null,2)],{type:"application/json"}));
        const a=document.createElement("a");a.href=url;a.download="model-profile.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Export</button>
      <button className="outline-button" disabled={pending} onClick={()=>file.current?.click()}>Import</button>
      <input ref={file} type="file" hidden accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(!f)return;
        void (async()=>{setPending(true);try {if(f.size>1024*1024)throw Error("File is too large");const data=JSON.parse(await f.text());
          if(!data||typeof data.name!=="string"||!data.config||typeof data.config!=="object"||Array.isArray(data.config))throw Error("Invalid model profile");
          const clean=Object.fromEntries(fields.filter(k=>data.config[k]!==undefined).map(k=>[k,data.config[k]]));
          const p:Profile=await request("","POST",{name:data.name,description:data.description??"",config:clean});setId(p.id);setName(p.name);await refresh();setResult("Model imported.");
        }catch(err){setResult(String(err));}finally{setPending(false);}})();}}/>
      <button className="outline-button" disabled={!selected||pending} onClick={async()=>{if(!window.confirm("Delete this model profile?"))return;try{await request("/"+id,"DELETE");setId("");setName("");await refresh();}catch(e){setResult(String(e));}}}>Delete</button>
    </div>
    {selected&&<details><summary>Saved model details</summary><pre>{JSON.stringify(Object.fromEntries(fields.map(k=>[k,selected.config[k]])),null,2)}</pre></details>}
    <details><summary>Test {selected?selected.name:"current model"} directly</summary>
      <p className="muted">This sends a model request and may incur provider charges.</p>
      {selected&&<p className="muted">Uses the selected saved settings. The current provider key is used when the provider matches.</p>}
      <textarea aria-label="Model test prompt" value={prompt} onChange={e=>setPrompt(e.target.value)}/>
      <button className="outline-button" disabled={pending||!prompt.trim()} onClick={()=>void test()}>{pending?"Testing…":"Test model"}</button>
    </details>
    {result&&<pre className="result-json" role="status">{result}</pre>}
  </section>;
}
