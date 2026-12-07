import { reviewSupportDraft, type SupportDraft } from './support'
import { DIAGNOSTIC_EVENTS } from './resilience'
import { diagnosticDefinition } from './diagnosticCodes'
export type SupportFormat='json'|'text'
export type SupportSelection={metadata?:boolean;events?:boolean;context?:boolean;extensions?:boolean}
export type SupportReviewRequest={draft:SupportDraft;selection:SupportSelection;format:SupportFormat;context?:{id:string;observedAt:string}}
export type SupportPreview={id:string;format:SupportFormat;content:string;redactions:number;diagnosticsStatus?:'ready'|'empty'|'partial'|'unavailable';extensionsStatus?:'ready'|'unavailable'}
export type SupportExportRequest={id:string;action:'copy'|'save'}
export type SupportExportResult='copied'|'saved'|'cancelled'|'failed'|'invalid'|'stale'|'busy'
export type PublicExtensionIdentity={id:string;version:string}
const exact=(value:unknown,keys:readonly string[])=>{
  if(!value||typeof value!=='object'||Array.isArray(value))return null
  const p=Object.getPrototypeOf(value)
  if(p!==Object.prototype&&p!==null)return null
  const obj=value as Record<string,unknown>
  return Object.keys(obj).every(k=>keys.includes(k))?obj:null
}
export function validateSupportReviewRequest(value:unknown):SupportReviewRequest|null{
  const raw=exact(value,['draft','selection','format','context'])
  if(!raw||(raw.format!=='json'&&raw.format!=='text'))return null
  const draft=exact(raw.draft,['kind','summary','description','expected','steps'])
  const selected=exact(raw.selection,['metadata','events','context','extensions'])
  if(!draft||!reviewSupportDraft(draft)||!selected||Object.values(selected).some(v=>typeof v!=='boolean'))return null
  const selection:SupportSelection={metadata:selected.metadata===true,events:selected.events===true,context:selected.context===true,extensions:selected.extensions===true}
  let context:SupportReviewRequest['context']
  if(raw.context!==undefined){
    const c=exact(raw.context,['id','observedAt'])
    if(!selection.context||!c||typeof c.id!=='string'||c.id.length>16||typeof c.observedAt!=='string'||c.observedAt.length!==24)return null
    const ms=Date.parse(c.observedAt)
    if(!Number.isFinite(ms)||new Date(ms).toISOString()!==c.observedAt||!DIAGNOSTIC_EVENTS.some(event=>{const d=diagnosticDefinition(event);return d!==null&&d.id===c.id&&d.severity!=='info'}))return null
    context={id:c.id,observedAt:c.observedAt}
  }
  if(selection.context&&!context)return null
  return {draft:{kind:draft.kind as SupportDraft['kind'],summary:draft.summary as string,description:draft.description as string,expected:draft.expected as string,steps:draft.steps as string},selection,format:raw.format,...(context?{context}:{})}
}
export function validateSupportExportRequest(value:unknown):SupportExportRequest|null{
  const raw=exact(value,['id','action'])
  if(!raw||typeof raw.id!=='string'||raw.id.length!==36||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(raw.id)||(raw.action!=='copy'&&raw.action!=='save'))return null
  return {id:raw.id,action:raw.action}
}
export function validPublicExtension(value:unknown):PublicExtensionIdentity|null{
  const item=exact(value,['id','version'])
  if(!item||typeof item.id!=='string'||/^[a-z][a-z0-9-]{0,31}\.[a-z][a-z0-9-]{0,31}$/.exec(item.id)?.[0]!==item.id||item.id.split('.').some(s=>['constructor','prototype'].includes(s))||typeof item.version!=='string'||item.version.length>64||/^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/.exec(item.version)?.[0]!==item.version)return null
  return {id:item.id,version:item.version}
}
