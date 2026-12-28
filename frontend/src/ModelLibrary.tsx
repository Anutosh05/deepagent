import React, {useEffect, useRef, useState} from "react";
import {type Config, initial} from "./catalog";
import {Field, InfoDialog, type HelpTopic} from "./ui";
import {fieldHelp} from "./help";

export type ModelProfile = {id:string; name:string; description:string; config:Partial<Config>; has_key:boolean};
const fields:(keyof Config)[] = ["mode","model","azure_endpoint","azure_deployment","azure_api_style",
  "azure_auth","azure_api_version","azure_send_temperature","temperature","max_tokens"];

async function request(path:string, method="GET", body?:unknown) {
  const r=await fetch("/api/model-profiles"+path,{method,headers:{"Content-Type":"application/json"},
    body:body===undefined?undefined:JSON.stringify(body)});
  const data=await r.json();
  if(!r.ok) throw new Error(typeof data.detail==="string"?data.detail:"Request failed");
  return data;
}
function notifyModelsChanged() {
  try {localStorage.setItem("deep-agents-models-updated",String(Date.now()));} catch { /* Optional notification. */ }
}
export function ModelLibrary({onClose}:{onClose:()=>void}) {
  const [profiles,setProfiles]=useState<ModelProfile[]>([]);
  const [id,setId]=useState(""), [name,setName]=useState(""), [description,setDescription]=useState("");
  const [config,setConfig]=useState<Config>({...initial,mode:"gemini"});
  const [prompt,setPrompt]=useState("Hello, briefly introduce yourself.");
  const [result,setResult]=useState(""), [pending,setPending]=useState(false);
  const [query,setQuery]=useState(""), [providerFilter,setProviderFilter]=useState("all");
  const importFile=useRef<HTMLInputElement>(null);
  const [help,setHelp]=useState<HelpTopic|null>(null);
  const field=(label:string,key:string,child:React.ReactElement<{id?:string}>)=>
    <Field label={label} topic={fieldHelp(key)} onHelp={setHelp}>{child}</Field>;
  const selected=profiles.find(p=>p.id===id);
  const refresh=()=>request("").then(setProfiles);
  useEffect(()=>{void refresh().catch(e=>setResult(String(e)));},[]);
  function load(p?:ModelProfile) {
    setId(p?.id??""); setName(p?.name??""); setDescription(p?.description??"");
    setConfig({...initial,mode:"gemini",...p?.config,api_key:"",model_profile_id:""}); setResult("");
  }
  function change<K extends keyof Config>(key:K,value:Config[K]) {
    setConfig(c=>({...c,[key]:value})); setResult("");
  }
  const needsKey=config.mode==="gemini"||(config.mode==="azure"&&config.azure_auth==="key");
  const sameCredentials=Boolean(selected?.has_key && selected.config.mode===config.mode &&
    selected.config.azure_auth===config.azure_auth && selected.config.azure_endpoint===config.azure_endpoint);
  const payload=()=>({...Object.fromEntries(fields.map(k=>[k,config[k]])),api_key:config.api_key||undefined});
  async function save() {
    setPending(true);
    try {
      const p:ModelProfile=await request(id?"/"+id:"",id?"PUT":"POST",{name,description,config:payload()});
      await refresh(); load(p); notifyModelsChanged(); setResult("Model saved.");
    } catch(e) {setResult(String(e));} finally {setPending(false);}
  }
  async function test() {
    setPending(true);
    try {
      const response=await request("/test","POST",{config:payload(),prompt,
        profile_id:!config.api_key&&sameCredentials?id:""});
      setResult(JSON.stringify(response,null,2));
    } catch(e) {setResult(String(e));} finally {setPending(false);}
  }
  return <main className="model-window">
    <div className="heading-line"><div><span className="eyebrow">MODEL LIBRARY</span><h1>Add or edit a model</h1></div>
      <button className="outline-button" onClick={onClose}>Close</button></div>
    <section className="panel">
      <div className="field-grid">
        <label>Search saved models<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search by name"/></label>
        <label>Filter providers<select value={providerFilter} onChange={e=>setProviderFilter(e.target.value)}>
          <option value="all">All providers</option><option value="scripted">Scripted</option>
          <option value="gemini">Gemini</option><option value="azure">Azure</option></select></label>
      </div>
      <div className="field-grid">
        {field("Saved model","model_profile",<select value={id} disabled={pending} onChange={e=>load(profiles.find(p=>p.id===e.target.value))}>
          <option value="">New model</option>{profiles.filter(p=>p.id===id||
            (p.name.toLowerCase().includes(query.toLowerCase())&&(providerFilter==="all"||p.config.mode===providerFilter)))
            .map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>)}
        {field("Model name","model_name",<input value={name} maxLength={100} onChange={e=>setName(e.target.value)} placeholder="e.g. Azure GPT production"/>)}
        {field("Description","model_description",<input value={description} maxLength={2000} onChange={e=>setDescription(e.target.value)}/>)}
        {field("Provider","provider",<select value={config.mode} onChange={e=>{setConfig(c=>({...c,mode:e.target.value as Config["mode"],api_key:""}));setResult("");}}>
          <option value="scripted">Scripted local</option><option value="gemini">Gemini</option><option value="azure">Azure OpenAI</option></select>)}
        {config.mode==="gemini"&&field("Model ID","model",<input value={config.model} onChange={e=>change("model",e.target.value)}/>)}
        {config.mode==="azure"&&<>
          {field("Resource endpoint","azure_endpoint",<input placeholder="https://resource.openai.azure.com" value={config.azure_endpoint} onChange={e=>change("azure_endpoint",e.target.value)}/>)}
          {field("Deployment name","azure_deployment",<input value={config.azure_deployment} onChange={e=>change("azure_deployment",e.target.value)}/>)}
          {field("Authentication","azure_auth",<select value={config.azure_auth} onChange={e=>change("azure_auth",e.target.value as Config["azure_auth"])}>
            <option value="key">API key</option><option value="entra">Microsoft Entra ID</option></select>)}
          {field("API format","azure_api_style",<select value={config.azure_api_style} onChange={e=>change("azure_api_style",e.target.value as Config["azure_api_style"])}>
            <option value="v1">Azure v1</option><option value="dated">Dated API</option></select>)}
          {config.azure_api_style==="dated"&&field("API version","azure_api_version",<input value={config.azure_api_version} onChange={e=>change("azure_api_version",e.target.value)}/>)}
          <label><input type="checkbox" checked={config.azure_send_temperature} onChange={e=>change("azure_send_temperature",e.target.checked)}/> Send temperature</label>
        </>}
        {needsKey&&field("API key","api_key",<input type="password" autoComplete="new-password" value={config.api_key}
          placeholder={sameCredentials?"Stored key available":"Enter API key"} onChange={e=>change("api_key",e.target.value)}/>)}
        {field("Temperature","temperature",<input type="number" min="0" max="2" step=".1" value={config.temperature} onChange={e=>change("temperature",Number(e.target.value))}/>)}
        {field("Max output tokens","max_tokens",<input type="number" min="128" max="32768" value={config.max_tokens} onChange={e=>change("max_tokens",Number(e.target.value))}/>)}
      </div>
      <div className="action-buttons">
        <button className="primary" disabled={pending||!name.trim()||(needsKey&&!config.api_key&&!sameCredentials)} onClick={()=>void save()}>{id?"Update model":"Save model"}</button>
        <button className="outline-button" disabled={pending} onClick={()=>load()}>New model</button>
        {id&&<button className="outline-button" disabled={pending} onClick={()=>{
          setId("");setName(name+" copy");setConfig(c=>({...c,api_key:""}));
          setResult("Copy created as a draft. Enter a key if required, then save.");}}>Duplicate</button>}
        <button className="outline-button" disabled={pending||!name.trim()} onClick={()=>{
          const clean=Object.fromEntries(fields.map(k=>[k,config[k]]));
          const url=URL.createObjectURL(new Blob([JSON.stringify({name,description,config:clean},null,2)],{type:"application/json"}));
          const a=document.createElement("a");a.href=url;a.download="model-profile.json";a.click();
          setTimeout(()=>URL.revokeObjectURL(url),1000);
        }}>Export JSON</button>
        <button className="outline-button" disabled={pending} onClick={()=>importFile.current?.click()}>Import JSON</button>
        <input ref={importFile} hidden type="file" accept=".json,application/json" onChange={async e=>{
          const file=e.target.files?.[0];e.target.value="";if(!file)return;
          try {
            if(file.size>1024*1024)throw Error("File is too large");
            const data=JSON.parse(await file.text());
            if(!data||typeof data.name!=="string"||!["scripted","gemini","azure"].includes(data.config?.mode))
              throw Error("Invalid model profile");
            const clean=Object.fromEntries(fields.filter(k=>data.config[k]!==undefined).map(k=>[k,data.config[k]]));
            setId("");setName(data.name);setDescription(typeof data.description==="string"?data.description:"");
            setConfig({...initial,...clean,api_key:""});setResult("Imported as a draft. Enter a key if required, then save.");
          }catch(err){setResult(String(err));}
        }}/>
        {id&&<button className="outline-button" disabled={pending} onClick={async()=>{if(!window.confirm("Delete this model?"))return;
          setPending(true);try{await request("/"+id,"DELETE");await refresh();load();notifyModelsChanged();}
          catch(e){setResult(String(e));}finally{setPending(false);}}}>Delete model</button>}
      </div>
      <p className="muted">Keys are protected on the hosting machine and are never returned to the browser.</p>
    </section>
    <section className="panel"><h2>Test model</h2>
      <p className="muted">Testing sends a request to the provider and may incur charges.</p>
      <textarea aria-label="Test prompt" value={prompt} onChange={e=>setPrompt(e.target.value)}/>
      <button className="outline-button" disabled={pending||!prompt.trim()||(needsKey&&!config.api_key&&!sameCredentials)} onClick={()=>void test()}>{pending?"Working…":"Test model"}</button>
      {result&&<pre className="result-json" role="status">{result}</pre>}
    </section>
    {help&&<InfoDialog topic={help} onClose={()=>setHelp(null)}/>}
  </main>;
}
