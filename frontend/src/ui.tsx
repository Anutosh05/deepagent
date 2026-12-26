import React, { useEffect, useId, useRef } from "react";

const paths: Record<string, React.ReactNode> = {
  moon: <path d="M20.5 14.5A9 9 0 0 1 9.5 3.5a9 9 0 1 0 11 11Z"/>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/></>,
  logo: <><path d="M12 2 22 7.5 12 13 2 7.5 12 2Z"/><path d="m2 12 10 5.5L22 12M2 16.5 12 22l10-5.5"/></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
  book: <><path d="M12 6c-3-2-6-2-10-1v13c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1Z"/><path d="M12 6v13"/></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
  sliders: <><path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></>,
  play: <path d="m8 4 12 8-12 8V4Z"/>,
  activity: <path d="M2 12h5l3-8 4 16 3-8h5"/>,
  cpu: <><rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4"/></>,
  bolt: <path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/>,
  cloud: <path d="M7 18a5 5 0 0 1-1-10 7 7 0 0 1 13 3 3.5 3.5 0 0 1-1 7H7Z"/>,
  chevron: <path d="m9 6 6 6-6 6"/>,
  down: <path d="m6 9 6 6 6-6"/>,
  info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/></>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  layers: <><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/></>,
  terminal: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3m6 0h4"/></>,
  check: <path d="m4 12 5 5L20 6"/>,
  graph: <><rect x="2" y="3" width="6" height="6" rx="1"/><rect x="16" y="15" width="6" height="6" rx="1"/><path d="M5 9v6h11"/></>,
  file: <><path d="M6 3h8l5 5v13H6Z"/><path d="M14 3v6h5M9 13h7m-7 4h7"/></>,
};

export function Icon({name, size=20, className=""}:{name:string; size?:number; className?:string}) {
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] ?? paths.file}</svg>;
}

export type HelpTopic = {title:string; summary:string; details?:string[]; example?:string};
export function Info({topic, onOpen}:{topic:HelpTopic; onOpen:(t:HelpTopic)=>void}) {
  return <button type="button" className="info-button" aria-label={`More information about ${topic.title}`}
    title={`About ${topic.title}`} onClick={()=>onOpen(topic)}><span aria-hidden="true">i</span></button>;
}
export function InfoDialog({topic, onClose}:{topic:HelpTopic; onClose:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current; dialog?.showModal(); return ()=>{dialog?.close();};},[]);
  return <dialog ref={ref} className="help-dialog" onCancel={onClose} onClick={e=>{if(e.target===e.currentTarget) onClose();}}>
    <div className="dialog-head"><span className="section-icon"><Icon name="info"/></span>
      <button className="icon-button" aria-label="Close information" onClick={onClose}><Icon name="close"/></button></div>
    <h2>{topic.title}</h2><p>{topic.summary}</p>
    {topic.details?.map((d,i)=><p key={i}>{d}</p>)}
    {topic.example&&<div className="callout"><strong>Example</strong><p>{topic.example}</p></div>}
    <button className="primary" onClick={onClose}>Got it</button>
  </dialog>;
}

export function Field({label, topic, onHelp, children, hint}:{label:string; topic:HelpTopic; onHelp:(t:HelpTopic)=>void; children:React.ReactElement<{id?:string}>; hint?:string}) {
  const id=useId();
  return <div className="field"><div className="field-label"><label htmlFor={id}>{label}</label><Info topic={topic} onOpen={onHelp}/></div>
    {React.cloneElement(children,{id})}{hint&&<small>{hint}</small>}</div>;
}
