import { diagnosticDefinition } from './diagnosticCodes'
import { validPublicExtension, type PublicExtensionIdentity, type SupportSelection } from './supportReview'
import { DIAGNOSTIC_EVENTS, diagnosticEntry, type DiagnosticEvent } from './resilience'
import { reviewSupportDraft, supportMetadata, SUPPORT_LIMITS, type ReviewedSupportDraft, type SupportMetadata } from './support'

export const REPORT_LIMITS = { bytes:65536, eventCount:50, ageMs:86400000, lineBytes:4096, inputBytes:2097152 } as const
type ReportEvent = NonNullable<ReturnType<typeof diagnosticEntry>>
type ReportContext = {id:string;observedAt:string}
type Selection = SupportSelection
export type SupportReport = ReviewedSupportDraft & {schemaVersion:1;redactions:number;metadata?:SupportMetadata;events?:ReportEvent[];context?:ReportContext;extensions?:PublicExtensionIdentity[]}
const encoder = new TextEncoder()
const size = (s:string) => encoder.encode(s).length
function record(value:unknown):Record<string,unknown>|null {
  if(!value||typeof value!=='object'||Array.isArray(value))return null
  const proto=Object.getPrototypeOf(value)
  return proto===Object.prototype||proto===null?value as Record<string,unknown>:null
}
function closed(value:unknown,allowed:readonly string[]):Record<string,unknown>|null {
  const obj=record(value)
  return obj&&Object.keys(obj).every(k=>allowed.includes(k))?obj:null
}
function utc(value:unknown):value is string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))return false
  const ms=Date.parse(value)
  return Number.isFinite(ms)&&new Date(ms).toISOString()===value
}
function projectedEvent(value:unknown):ReportEvent|null {
  const obj=record(value)
  if(!obj||!utc(obj.at)||!diagnosticDefinition(obj.event))return null
  return diagnosticEntry(obj.event as DiagnosticEvent,obj.code,new Date(obj.at))
}
/** Pure projection of already bounded input; no filesystem access. Never returns raw lines. */
export function collectReportEvents(lines:Iterable<unknown>,now=new Date()):ReportEvent[] {
  return scanReportEvents(lines,now).events
}
export function scanReportEvents(lines:Iterable<unknown>,now=new Date()):{events:ReportEvent[];discarded:boolean} {
  const time=now.getTime()
  if(!Number.isFinite(time))return {events:[],discarded:true}
  let bytes=0,discarded=false
  const events:ReportEvent[]=[]
  for(const line of lines){
    if(typeof line!=='string'){discarded=true;continue}
    if(line.length>=REPORT_LIMITS.inputBytes){discarded=true;break}
    const length=size(line)+1
    bytes+=length
    if(bytes>REPORT_LIMITS.inputBytes){discarded=true;break}
    if(length>REPORT_LIMITS.lineBytes){discarded=true;continue}
    if(!line.trim())continue
    try{
      const entry=projectedEvent(JSON.parse(line))
      if(!entry){discarded=true;continue}
      const timestamp=Date.parse(entry.at)
      if(timestamp<time-REPORT_LIMITS.ageMs||timestamp>time)continue
      events.push(entry)
      events.sort((a,b)=>a.at.localeCompare(b.at)||a.event.localeCompare(b.event)||(a.code??0)-(b.code??0))
      if(events.length>REPORT_LIMITS.eventCount)events.shift()
    }catch{discarded=true}
  }
  return {events,discarded}
}
/** Best-effort free-text redaction, not a guarantee of anonymity. */
export function redactReportText(value:string):{text:string;replacements:number} {
  let text=value
  let replacements=0
  const rules:[RegExp,string][]=[
    [/\b(?:https?|wss?|ftp):\/\/[^\s<>"']+/gi,'[redacted URL]'],
    [/\bauthorization\s*[:=]\s*(?:(?:bearer|basic)\s+)?(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,'[redacted authorization]'],
    [/\bbearer\s+[^\s,;]+/gi,'[redacted authorization]'],
    [/\b(?:token|api[-_ ]?key|password|passwd|secret|cookie|session(?:id)?|account[-_ ]?id|username)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,'[redacted credential]'],
    [/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g,'[redacted email]'],
    [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[redacted IP]'],
    [/\b[A-Za-z]:\\[^\s<>"|?*;]+/g,'[redacted path]'],
    [/(?:\\\\[^\\\s]+\\[^\s<>"|?*;]+|\/(?:home|Users|var|tmp|etc|mnt)\/[^\s<>"';]+)/g,'[redacted path]'],
    [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[redacted token]'],

  ]
  for(const [pattern,replacement] of rules)text=text.replace(pattern,()=>{replacements++;return replacement})
  text=Array.from(text,char=>{const n=char.codePointAt(0)!;if(n<32&&n!==9&&n!==10&&n!==13||n>=127&&n<=159||n>=0x202a&&n<=0x202e||n>=0x2066&&n<=0x2069){replacements++;return '[redacted control]'}return char}).join('')
  return {text,replacements}
}
function parseSelection(value:unknown):Selection|null {
  const obj=closed(value,['metadata','events','context','extensions'])
  if(!obj||Object.values(obj).some(v=>typeof v!=='boolean'))return null
  return obj as Selection
}
export function contextProjection(value:unknown):ReportContext|null {
  const obj=record(value)
  if(!obj||typeof obj.id!=='string'||!utc(obj.observedAt))return null
  if(!DIAGNOSTIC_EVENTS.some(event=>{const d=diagnosticDefinition(event);return d!==null&&d.id===obj.id&&d.severity!=='info'}))return null
  return {id:obj.id,observedAt:obj.observedAt}
}
export function buildSupportReport(value:unknown,now=new Date()):SupportReport|null {
  const obj=record(value)
  if(!obj)return null
  const selection=parseSelection(obj.selection),draft=reviewSupportDraft(obj.draft)
  if(!selection||!draft)return null
  let redactions=0
  const clean=(s:string)=>{const redacted=redactReportText(s);redactions+=redacted.replacements;return redacted.text}
  const report:SupportReport={schemaVersion:1,kind:draft.kind,summary:clean(draft.summary),description:clean(draft.description),redactions:0}
  if(draft.expected)report.expected=clean(draft.expected)
  if(draft.steps)report.steps=clean(draft.steps)
  report.redactions=redactions
  if(selection.metadata){
    const metadata=supportMetadata(obj.metadata)
    if(Object.keys(metadata).length)report.metadata=metadata
  }
  if(selection.events)report.events=collectReportEvents(Array.isArray(obj.events)?obj.events:[],now)
  if(selection.extensions&&Array.isArray(obj.extensions)){
    const extensions=projectExtensions(obj.extensions)
    if(extensions===null)return null
    report.extensions=extensions
  }
  if(selection.context){const context=contextProjection(obj.context);if(context)report.context=context}
  return serializeSupportReport(report,'json')!==null?report:null
}
function projectExtensions(value:unknown):PublicExtensionIdentity[]|null {
  if(!Array.isArray(value)||value.length>20)return null
  const items:PublicExtensionIdentity[]=[]
  const ids=new Set<string>()
  for(const raw of value){const item=validPublicExtension(raw);if(!item||ids.has(item.id))return null;ids.add(item.id);items.push(item)}
  return items.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
}
/** Closed export shape; reject unknown fields and noncanonical projections rather than silently exporting them. */
export function serializeSupportReport(value:unknown,format:'json'|'text'):string|null {
  const obj=closed(value,['schemaVersion','kind','summary','description','expected','steps','redactions','metadata','events','context','extensions'])
  if(!obj||obj.schemaVersion!==1||typeof obj.redactions!=='number'||!Number.isSafeInteger(obj.redactions)||obj.redactions<0||obj.redactions>10000)return null
  if(!['bug','suggestion','other'].includes(obj.kind as string))return null
  const clean:SupportReport={schemaVersion:1,kind:obj.kind as SupportReport['kind'],summary:'',description:'',redactions:obj.redactions}
  for(const field of ['summary','description','expected','steps'] as const){
    const text=obj[field]
    if(text===undefined&&(field==='expected'||field==='steps'))continue
    if(typeof text!=='string'||!text.trim()||text.length>SUPPORT_LIMITS[field]*4||redactReportText(text).text!==text)return null
    if((field==='expected'||field==='steps')&&obj.kind!=='bug')return null
    clean[field]=text
  }
  if(obj.metadata!==undefined){
    const raw=closed(obj.metadata,['version','platform','arch'])
    if(!raw)return null
    const metadata=supportMetadata(raw)
    if(!Object.keys(metadata).length||Object.keys(raw).some(k=>metadata[k as keyof SupportMetadata]!==raw[k]))return null
    clean.metadata=metadata
  }
  if(obj.context!==undefined){
    const raw=closed(obj.context,['id','observedAt']),context=contextProjection(raw)
    if(!context)return null
    clean.context=context
  }
  if(obj.events!==undefined){
    if(!Array.isArray(obj.events)||obj.events.length>REPORT_LIMITS.eventCount)return null
    const events:ReportEvent[]=[]
    for(const entry of obj.events){
      const raw=closed(entry,['at','event','diagnosticId','severity','code']),projected=projectedEvent(raw)
      if(!raw||!projected||Object.keys(raw).length!==Object.keys(projected).length||Object.keys(raw).some(k=>raw[k]!==projected[k as keyof ReportEvent]))return null
      events.push(projected)
    }
    clean.events=events
  }
  if(obj.extensions!==undefined){const items=projectExtensions(obj.extensions);if(!items)return null;clean.extensions=items}
  const json=JSON.stringify(clean,null,2)+'\n'
  if(size(json)>REPORT_LIMITS.bytes)return null
  if(format==='json')return json
  if(format!=='text')return null
  const text=['IdleProject support report (v1)', 'Kind: '+clean.kind, 'Summary: '+clean.summary, 'Description:\n'+clean.description, ...(clean.expected?['Expected:\n'+clean.expected]:[]), ...(clean.steps?['Steps:\n'+clean.steps]:[]), 'Redactions: '+clean.redactions, ...(clean.metadata?['Metadata:\n'+JSON.stringify(clean.metadata,null,2)]:[]), ...(clean.context?['Context:\n'+JSON.stringify(clean.context,null,2)]:[]), ...(clean.events?['Diagnostics:\n'+clean.events.map(e=>JSON.stringify(e)).join('\n')]:[]), ...(clean.extensions?['Extensions:\n'+JSON.stringify(clean.extensions,null,2)]:[])].join('\n\n')+'\n'
  return size(text)<=REPORT_LIMITS.bytes?text:null
}
