import { join } from 'node:path'
import { atomicWrite } from '../../../shared/workspaceStore'
import { parseExtensionJson } from '../../../shared/extensions/manifest'
import { decodeUtf8,digestBytes,exactRecord,readRegularFile } from '../localPackage'
export const CONSENT_FILE='companion.read-consent.json'
export const REFRESH_FILE='companion.refresh-fast.json'
const LIMIT=64*1024,MAX=256
const uuid=(id:unknown):id is string=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.exec(id)?.[0]===id
// Local configuration only. Never contains game data or runtime leases.
export class CompanionConsentStore{
 private tail:Promise<void>=Promise.resolve()
 private pending=0
 private failed=false
 private constructor(private path:string,private scope:string,private ids:Set<string>){}
 static async open(root:string,scope:string,filename=CONSENT_FILE){
  const path=join(root,filename)
  let bytes:Buffer
  try{bytes=await readRegularFile(path,LIMIT)}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return new CompanionConsentStore(path,scope,new Set());throw e}
  const envelope=exactRecord(parseExtensionJson(decodeUtf8(bytes),LIMIT),['format','payload','sha256'])
  if(envelope.format!==1||typeof envelope.payload!=='string'||digestBytes(Buffer.from(envelope.payload))!==envelope.sha256)throw new Error('invalid-companion-consent')
  const raw=exactRecord(parseExtensionJson(envelope.payload,LIMIT),['scope','accounts'])
  if(typeof raw.scope!=='string'||!Array.isArray(raw.accounts)||raw.accounts.length>MAX||!raw.accounts.every(uuid)||new Set(raw.accounts).size!==raw.accounts.length)throw new Error('invalid-companion-consent')
  return new CompanionConsentStore(path,scope,new Set(raw.scope===scope?raw.accounts:[]))
 }
 has(id:string){return !this.failed&&!this.pending&&this.ids.has(id)}
 private change(build:(ids:Set<string>)=>void){
  this.pending++
  const task=this.tail.then(async()=>{
   if(this.failed)throw new Error('companion-consent-unavailable')
   const next=new Set(this.ids);build(next)
   if(next.size>MAX)throw new Error('companion-consent-limit')
   if(next.size===this.ids.size&&[...next].every(id=>this.ids.has(id)))return
   const payload=JSON.stringify({scope:this.scope,accounts:[...next].sort()})
   await atomicWrite(this.path,JSON.stringify({format:1,payload,sha256:digestBytes(Buffer.from(payload))}))
   this.ids=next
  }).catch(e=>{this.failed=true;this.ids.clear();throw e}).finally(()=>{this.pending--})
  this.tail=task.catch(()=>undefined);return task
 }
 async allow(id:string){if(!uuid(id))throw new Error('invalid-account');await this.change(ids=>{ids.add(id)})}
 revoke(id:string){return this.change(ids=>{ids.delete(id)})}
 revokeAll(){return this.change(ids=>ids.clear())}
}
