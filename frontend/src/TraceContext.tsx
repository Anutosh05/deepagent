import React from "react";

export type MessageView = {role?:string; name?:string|null; id?:string|null; tool_call_id?:string|null;
  sender?:string; recipient?:string; content?:unknown; tool_calls?:{name?:string; id?:string; args?:unknown}[]};
export type EventContext = {summary?:string; scope?:string; sender?:string; receiver?:string; trigger?:string;
  node?:string|null; step?:number|null; triggers?:unknown; correlation_id?:string; tool_call_id?:string;
  tool_name?:string; arguments?:unknown; messages?:MessageView[]; runtime?:Record<string,unknown>;
  frame_id?:number; parent_frame?:number|null; file?:string; line?:number; previous_line?:number|null; task_id?:string;
  checkpoint_id?:string; next_nodes?:string[]; state_keys?:string[]; available_tools?:string[]; settings?:unknown;
  error?:string; error_message?:string; duration_ms?:number};

const format=(v:unknown)=>typeof v==="string"?v:JSON.stringify(v,null,2)??"—";
export function ContextView({context,onRelated}:{context?:EventContext;onRelated?:(id:string)=>void}) {
  if(!context) return <p className="muted">This recording has no attribution metadata. Inspect the raw payload or capture a new run.</p>;
  const c=context;
  return <div className="context-view">
    <strong>{c.summary||"Event context"}</strong>
    <div className="context-route"><span>{c.sender||"Unknown sender"}</span><b aria-label="to">→</b><span>{c.receiver||"Unknown recipient"}</span></div>
    <dl className="context-facts">
      <dt>Trigger</dt><dd>{c.trigger||"Not reported"}</dd>
      {c.scope&&<><dt>Scope</dt><dd>{c.scope}</dd></>}
      {c.node&&<><dt>Graph node</dt><dd>{c.node}</dd></>}
      {c.step!=null&&<><dt>Graph step</dt><dd>{c.step}</dd></>}
      {c.task_id&&<><dt>Task ID</dt><dd>{c.task_id}</dd></>}
      {c.tool_name&&<><dt>Tool</dt><dd>{c.tool_name}</dd></>}
      {c.tool_call_id&&<><dt>Tool call ID</dt><dd>{c.tool_call_id}</dd></>}
      {c.correlation_id&&<><dt>Invocation ID</dt><dd>{c.correlation_id}</dd></>}
      {c.file&&<><dt>Source</dt><dd>{c.file}:{c.line}</dd></>}
      {c.frame_id!=null&&<><dt>Frame ID</dt><dd>{c.frame_id}</dd></>}
      {c.parent_frame!=null&&<><dt>Parent frame</dt><dd>{c.parent_frame}</dd></>}
      {c.previous_line!=null&&<><dt>Previous line</dt><dd>{c.previous_line}</dd></>}
      {c.checkpoint_id&&<><dt>Checkpoint</dt><dd>{c.checkpoint_id}</dd></>}
      {c.next_nodes&&<><dt>Next nodes</dt><dd>{c.next_nodes.join(", ")||"None"}</dd></>}
      {c.state_keys&&<><dt>State fields</dt><dd>{c.state_keys.join(", ")||"None"}</dd></>}
      {c.duration_ms!=null&&<><dt>Duration</dt><dd>{c.duration_ms.toFixed(2)} ms</dd></>}
      {c.error&&<><dt>Error</dt><dd>{format(c.error)}{c.error_message?`: ${format(c.error_message)}`:""}</dd></>}
    </dl>
    {onRelated&&(c.tool_call_id||c.correlation_id)&&<button className="outline-button" onClick={()=>onRelated(c.tool_call_id||c.correlation_id!)}>Find related events</button>}
    {c.arguments!=null&&<details className="context-block" open><summary>Tool arguments</summary><pre>{format(c.arguments)}</pre></details>}
    {!!c.messages?.length&&<details className="context-block" open><summary>Messages ({c.messages.length})</summary>
      {c.messages.map((m,i)=><div className="message-context" key={i}>
        <strong>{m.role||"Unknown role"}{m.name?` · ${m.name}`:""}</strong>
        {m.sender&&<small>{m.sender} → {m.recipient||"Unknown recipient"}</small>}
        {m.tool_call_id&&<small>Reply to tool call {m.tool_call_id}</small>}
        {m.id&&<small>Message ID {m.id}</small>}
        {m.content!==null&&m.content!==undefined&&m.content!==""&&(m.role==="system"?
          <details className="context-block"><summary>System instructions</summary><pre>{format(m.content)}</pre></details>:
          <pre>{format(m.content)}</pre>)}
        {m.tool_calls?.map((call,j)=><div key={j}><small>Requests {call.name} · {call.id||"ID unavailable"}</small><pre>{format(call.args)}</pre></div>)}
      </div>)}
    </details>}
    {c.triggers!=null&&<details className="context-block"><summary>Runtime triggers</summary><pre>{format(c.triggers)}</pre></details>}
    {c.runtime&&<details className="context-block"><summary>Runtime metadata</summary><pre>{format(c.runtime)}</pre></details>}
    {c.available_tools&&<details className="context-block"><summary>Available tools ({c.available_tools.length})</summary><pre>{format(c.available_tools)}</pre></details>}
    {c.settings!=null&&<details className="context-block"><summary>Model settings</summary><pre>{format(c.settings)}</pre></details>}
  </div>;
}
