import { diagnosticDefinition } from './diagnosticCodes'

export const SUPPORT_KINDS = ['bug','suggestion','other'] as const
export type SupportKind = typeof SUPPORT_KINDS[number]
export const SUPPORT_LIMITS = {summary:120,description:2000,expected:2000,steps:2000} as const
export type SupportDraft = {kind:SupportKind;summary:string;description:string;expected:string;steps:string}
export type ReviewedSupportDraft = {kind:SupportKind;summary:string;description:string;expected?:string;steps?:string}
export type SupportContext = {id:string;recovery:NonNullable<ReturnType<typeof diagnosticDefinition>>['recovery'];observedAt:string}
export type SupportMetadata = {version?:string;platform?:string;arch?:string}

export function emptySupportDraft(kind:SupportKind):SupportDraft {
  return {kind,summary:'',description:'',expected:'',steps:''}
}
export function hasSupportDraft(draft:SupportDraft):boolean {
  return Boolean(draft.summary.trim()||draft.description.trim()||draft.expected.trim()||draft.steps.trim())
}
export function reviewSupportDraft(value:unknown):ReviewedSupportDraft|null {
  if(!value||typeof value!=='object')return null
  const draft=value as Partial<SupportDraft>
  if(!SUPPORT_KINDS.includes(draft.kind as SupportKind))return null
  for(const field of ['summary','description','expected','steps'] as const){
    if(typeof draft[field]!=='string'||draft[field].length>SUPPORT_LIMITS[field])return null
  }
  const kind=draft.kind!,summary=draft.summary!.trim(),description=draft.description!.trim()
  if(!summary||!description)return null
  const expected=draft.expected!.trim(),steps=draft.steps!.trim()
  return {kind,summary,description,...(kind==='bug'&&expected?{expected}:{}),...(kind==='bug'&&steps?{steps}:{})}
}
/** Observation time is when the local context is captured, not the time of the original event. */
export function createSupportContext(event:unknown,now=new Date()):SupportContext|null {
  const d=diagnosticDefinition(event)
  if(!d||d.severity==='info'||!Number.isFinite(now.getTime()))return null
  return {id:d.id,recovery:d.recovery,observedAt:now.toISOString()}
}
/** Minimal explicit projection; no machine identity, arbitrary paths or session metadata. */
export function supportMetadata(value:unknown):SupportMetadata {
  if(!value||typeof value!=='object')return {}
  const raw=value as Record<string,unknown>,result:SupportMetadata={}
  if(typeof raw.version==='string'&&raw.version.length<=64&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/.test(raw.version))result.version=raw.version
  if(typeof raw.platform==='string'&&['win32','darwin','linux'].includes(raw.platform))result.platform=raw.platform
  if(typeof raw.arch==='string'&&['x64','arm64','ia32','arm','riscv64'].includes(raw.arch))result.arch=raw.arch
  return result
}
