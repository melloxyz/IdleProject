import type {PackageProvenance} from '../marketplace/policy'
import { parseExtensionJson, type ExtensionManifest } from './manifest'
import type { DynamicDashboard } from './dynamicDashboard'
export type ExtensionCommand = {kind:'list'|'pick'} | {kind:'remove';id:string;digest:string} | {kind:'enable'|'disable';id:string;digest:string;accountId:string}
export type StaticPanel = Readonly<{title:string;text:string}>
export type CenterEntry = {manifest:ExtensionManifest;digest:string;compatible:boolean;provenance?:PackageProvenance;blocked?:boolean;hasPanel:boolean;panel:StaticPanel|null;dashboard?:DynamicDashboard|null;accounts:{id:string;enabled:boolean;live:boolean}[]}
export type CenterResult = {status:'ok'|'cancelled'|'unavailable'|'failed';entries:CenterEntry[]}
const idPattern = /^[a-z][a-z0-9-]{0,31}\.[a-z][a-z0-9-]{0,31}$/
const digestPattern = /^[a-f0-9]{64}$/
const accountPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const matches = (v:unknown,p:RegExp) => typeof v==='string' && p.exec(v)?.[0]===v
const record = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v)
const exact = (v:Record<string,unknown>,keys:string[]) => Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k))
export function validateExtensionCommand(v:unknown):v is ExtensionCommand {
  if(!record(v)) return false
  if(v.kind==='list'||v.kind==='pick') return exact(v,['kind'])
  if(!matches(v.id,idPattern)||!matches(v.digest,digestPattern)) return false
  if(v.kind==='remove') return exact(v,['kind','id','digest'])
  return (v.kind==='enable'||v.kind==='disable') && exact(v,['kind','id','digest','accountId']) && matches(v.accountId,accountPattern)
}
export function parseStaticPanel(raw:string):StaticPanel|null {
  try {
    const v=parseExtensionJson(raw,16*1024)
    if(!record(v)||!exact(v,['title','text'])) return null
    const plain=(x:unknown,max:number):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!/[\p{Cf}\p{Cc}]/u.test(x)
    return plain(v.title,80)&&plain(v.text,2000)?Object.freeze({title:v.title,text:v.text}):null
  } catch {return null}
}
