import {createHash} from 'node:crypto'
import {lstat,mkdir,open,realpath,unlink} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {accountBelongsToScope,accountEligible,compareVersions,isBrowserAccountId,isBrowserDigest,isBrowserExtensionId,parseDescriptor,
  type BrowserAccountIdentity,type BrowserDescriptor,type BrowserTabIdentity} from '@shared/browserExtensions/contract'
import {parseExtensionJson} from '@shared/extensions/manifest'
import {atomicWrite,readBounded} from '@shared/workspaceStore'
import {verifyBrowserPackage} from './packages'

const MAX_REGISTRY=1024*1024,MAX_ENTRIES=64,MAX_GRANTS=512
const invalid=():never=>{throw new Error('Browser extension registry operation rejected')}
const missing=(error:unknown):boolean=>(error as NodeJS.ErrnoException)?.code==='ENOENT'
const hash=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex')
const samePath=(a:string,b:string)=>process.platform==='win32'?resolve(a).toLowerCase()===resolve(b).toLowerCase():resolve(a)===resolve(b)
type Grant=Readonly<{accountId:string;gameId:string;origin:string;policyDigest:string;lastGoodDigest:string|null}>
type Entry=Readonly<{descriptor:BrowserDescriptor;globalEnabled:boolean;grants:readonly Grant[]}>
type RegistryState=Readonly<{format:1;entries:readonly Entry[]}>
type RegistrySnapshot=Readonly<{blocked:boolean;busy:boolean;revision:number;entries:readonly Entry[]}>
type MutationScope=Readonly<{id?:string;accountId?:string}>
type PendingMutation=Readonly<{scope:MutationScope;authority:boolean}>
type RegistryOptions=Readonly<{
  isReviewed:(descriptor:BrowserDescriptor)=>boolean
  // Main-only reviewed update authority; absent means no promotion.
  isLatest?:(descriptor:BrowserDescriptor)=>boolean
  getAccount:(id:string)=>{account:BrowserAccountIdentity;tab:BrowserTabIdentity}|null
  // The caller must set this only inside an explicitly isolated native fixture.
  allowLoopback?:boolean
}>
const empty=():RegistryState=>Object.freeze({format:1,entries:Object.freeze([])})
function fields(value:unknown,keys:readonly string[]):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))return invalid()
  const item=value as Record<string,unknown>
  if(Object.keys(item).length!==keys.length||keys.some(key=>!Object.hasOwn(item,key)))return invalid()
  return item
}
function parseState(value:unknown,allowLoopback:boolean):RegistryState{
  const item=fields(value,['format','entries'])
  if(item.format!==1||!Array.isArray(item.entries)||item.entries.length>MAX_ENTRIES)return invalid()
  const ids=new Set<string>();let count=0
  const entries=item.entries.map(raw=>{
    const e=fields(raw,['descriptor','globalEnabled','grants']),descriptor=parseDescriptor(e.descriptor,allowLoopback)
    if(ids.has(descriptor.id)||typeof e.globalEnabled!=='boolean'||!Array.isArray(e.grants)||e.grants.length>MAX_GRANTS)return invalid()
    ids.add(descriptor.id)
    const accounts=new Set<string>()
    const grants=e.grants.map(rawGrant=>{
      // Existing format-1 grants predate native readiness; migrate without granting trust.
      const hasLastGood=!!rawGrant&&typeof rawGrant==='object'&&Object.hasOwn(rawGrant,'lastGoodDigest')
      const g=fields(rawGrant,hasLastGood?['accountId','gameId','origin','policyDigest','lastGoodDigest']:['accountId','gameId','origin','policyDigest'])
      const lastGoodDigest=hasLastGood?g.lastGoodDigest:null
      if(lastGoodDigest!==null&&!isBrowserDigest(lastGoodDigest))return invalid()
      if(!isBrowserAccountId(g.accountId)||accounts.has(g.accountId)||g.gameId!==descriptor.gameId||g.origin!==descriptor.scope.origin||
        !isBrowserDigest(g.policyDigest)||++count>MAX_GRANTS)return invalid()
      accounts.add(g.accountId)
      return Object.freeze({accountId:g.accountId,gameId:descriptor.gameId,origin:descriptor.scope.origin,policyDigest:g.policyDigest,lastGoodDigest})
    })
    return Object.freeze({descriptor,globalEnabled:e.globalEnabled,grants:Object.freeze(grants)})
  })
  return Object.freeze({format:1,entries:Object.freeze(entries)})
}
async function ensureRoot(path:string):Promise<void>{
  if(path.length>170)return invalid()
  await mkdir(path,{recursive:true})
  const s=await lstat(path)
  if(!s.isDirectory()||s.isSymbolicLink()||!samePath(await realpath(path),path))return invalid()
}
async function pathExists(path:string):Promise<boolean>{try{await lstat(path);return true}catch(e){if(missing(e))return false;throw e}}
async function optionalState(path:string):Promise<Buffer|null>{
  try{
    const before=await lstat(path)
    if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1||!samePath(await realpath(path),path)||before.size>MAX_REGISTRY)return invalid()
    const data=await readBounded(path,MAX_REGISTRY)
    const after=await lstat(path)
    if(!after.isFile()||after.isSymbolicLink()||after.nlink!==1||after.dev!==before.dev||after.ino!==before.ino||after.size!==data.length||after.mtimeMs!==before.mtimeMs)return invalid()
    return data
  }catch(e){if(missing(e))return null;throw e}
}
/** This registry holds preferences, not trust. Only a separately authenticated
 * catalog may supply isReviewed. Never accept the root/options from IPC. */
export class BrowserExtensionRegistry {
  private state:RegistryState=empty()
  private unavailable=false
  private pending=0
  private readonly pendingMutations=new Set<PendingMutation>()
  private generation=0
  private diskDigest:string|null=null
  private tail:Promise<unknown>=Promise.resolve()
  private constructor(private readonly root:string,private readonly options:RegistryOptions){}
  static async open(root:string,options:RegistryOptions):Promise<BrowserExtensionRegistry>{
    const registry=new BrowserExtensionRegistry(resolve(root),options)
    try{
      await ensureRoot(registry.root)
      if(await pathExists(registry.marker))return registry.block()
      const data=await optionalState(registry.file)
      if(data){
        registry.state=parseState(parseExtensionJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data),MAX_REGISTRY,100_000),registry.allowLoopback)
        registry.diskDigest=hash(data)
      }
    }catch{registry.block()}
    return registry
  }
  private get file(){return join(this.root,'registry.json')}
  private get marker(){return join(this.root,'mutation.pending')}
  private get allowLoopback(){return this.options.allowLoopback===true}
  get revision(){return this.generation}
  private block():this{this.unavailable=true;this.generation++;return this}
  snapshot():RegistrySnapshot{
    return Object.freeze({blocked:this.unavailable,busy:this.pending>0,revision:this.generation,entries:this.unavailable?empty().entries:this.state.entries})
  }
  private reviewed(descriptor:BrowserDescriptor):boolean{
    try{return this.options.isReviewed(descriptor)===true}catch{return false}
  }
  private entry(id:string):Entry{
    if(!isBrowserExtensionId(id))return invalid()
    const entry=this.state.entries.find(e=>e.descriptor.id===id)
    return entry??invalid()
  }
  private replace(entry:Entry):RegistryState{return {format:1,entries:this.state.entries.map(e=>e.descriptor.id===entry.descriptor.id?entry:e)}}
  /** Generation changes before any async effect; manager must re-check after
   * every native await and revoke loaded contexts on mutations. */
  private mutate(change:()=>RegistryState|Promise<RegistryState>,scope:MutationScope={},authority=true):Promise<void>{
    this.generation++;this.pending++
    const mutation:PendingMutation={scope,authority}
    this.pendingMutations.add(mutation)
    const run=this.tail.then(async()=>{
      if(this.unavailable)return invalid()
      const next=parseState(await change(),this.allowLoopback),json=JSON.stringify(next)
      if(Buffer.byteLength(json)>MAX_REGISTRY)return invalid()
      // Validation errors before a durable transaction do not corrupt the registry.
      try{
        await ensureRoot(this.root)
        const disk=await optionalState(this.file)
        if((disk?hash(disk):null)!==this.diskDigest||await pathExists(this.marker))return invalid()
        const marker=await open(this.marker,'wx',0o600)
        try{await marker.writeFile('Browser extension registry mutation pending\n');await marker.sync()}finally{await marker.close()}
        await atomicWrite(this.file,json)
        this.diskDigest=hash(json)
        await unlink(this.marker)
        this.state=next
      }catch{this.block();return invalid()}
    }).finally(()=>{this.pending--;this.pendingMutations.delete(mutation)})
    this.tail=run.catch(()=>undefined)
    return run
  }
  install(raw:BrowserDescriptor):Promise<void>{
    return this.mutate(async()=>{
      const descriptor=parseDescriptor(raw,this.allowLoopback)
      if(!this.reviewed(descriptor)||this.state.entries.some(e=>e.descriptor.id===descriptor.id))return invalid()
      await verifyBrowserPackage(join(this.root,'packages'),descriptor,this.allowLoopback)
      if(!this.reviewed(descriptor))return invalid()
      return {format:1,entries:[...this.state.entries,{descriptor,globalEnabled:false,grants:[]}]}
    },{id:raw.id})
  }
  /** Called at a safe account reopen boundary, never merely on download. Keep
   * previous acknowledgements, which only authorize an identical fingerprint. */
  promote(raw:BrowserDescriptor):Promise<void>{
    return this.mutate(async()=>{
      const next=parseDescriptor(raw,this.allowLoopback),entry=this.entry(next.id),prior=entry.descriptor
      const trusted=()=>this.reviewed(next)&&this.options.isLatest?.(next)===true
      if(next.gameId!==prior.gameId||next.scope.origin!==prior.scope.origin||compareVersions(next.version,prior.version)<=0||!trusted())return invalid()
      await verifyBrowserPackage(join(this.root,'packages'),next,this.allowLoopback)
      if(!trusted())return invalid()
      return this.replace({...entry,descriptor:next})
    },{id:raw.id},false)
  }
  setGlobal(id:string,enabled:boolean):Promise<void>{
    return this.mutate(()=>{
      const e=this.entry(id)
      if(typeof enabled!=='boolean'||(enabled&&!this.reviewed(e.descriptor)))return invalid()
      return this.replace({...e,globalEnabled:enabled})
    },{id})
  }
  setAccount(id:string,accountId:string,enabled:boolean,acknowledgedPolicyDigest?:string):Promise<void>{
    return this.mutate(()=>{
      const e=this.entry(id),d=e.descriptor
      if(!isBrowserAccountId(accountId)||typeof enabled!=='boolean')return invalid()
      let grants=e.grants.filter(g=>g.accountId!==accountId)
      if(enabled){
        const identity=this.options.getAccount(accountId)
        if(!identity||identity.account.id!==accountId||!accountBelongsToScope(d.scope,identity.account,identity.tab)||
          acknowledgedPolicyDigest!==d.policyDigest||!this.reviewed(d))return invalid()
        grants=[...grants,{accountId,gameId:d.gameId,origin:d.scope.origin,policyDigest:d.policyDigest,lastGoodDigest:null}]
      }else if(acknowledgedPolicyDigest!==undefined)return invalid()
      return this.replace({...e,grants})
    },{id,accountId})
  }
  /** Only a main-owned, successfully ready native slot can record this hint.
   * It is not trust: signed review and the live grant are always revalidated. */
  recordLastGood(accountId:string,url:string,descriptors:readonly BrowserDescriptor[]):Promise<void>{
    if(!isBrowserAccountId(accountId)||!descriptors.length)return Promise.resolve()
    if(descriptors.every(d=>this.state.entries.find(e=>e.descriptor.id===d.id)?.grants.find(g=>g.accountId===accountId)?.lastGoodDigest===d.digest))return Promise.resolve()
    return this.mutate(()=>{
      if(descriptors.some(d=>this.desiredPinned(d,accountId,url)===null))return invalid()
      return {format:1,entries:this.state.entries.map(e=>{
        const ready=descriptors.find(d=>d.id===e.descriptor.id)
        return ready?{...e,grants:e.grants.map(g=>g.accountId===accountId?{...g,lastGoodDigest:ready.digest}:g)}:e
      })}
    },{accountId},false)
  }
  revokeAccount(accountId:string):Promise<void>{
    return this.mutate(()=>{
      if(!isBrowserAccountId(accountId))return invalid()
      return {format:1,entries:this.state.entries.map(e=>({...e,grants:e.grants.filter(g=>g.accountId!==accountId)}))}
    },{accountId})
  }
  revokeAll():Promise<void>{return this.mutate(()=>({format:1,entries:this.state.entries.map(e=>({...e,grants:[]}))}))}
  uninstall(id:string):Promise<void>{
    return this.mutate(()=>{
      this.entry(id)
      return {format:1,entries:this.state.entries.filter(e=>e.descriptor.id!==id)}
    },{id})
  }
  /** Unrelated grants remain usable during scoped durable transactions. A
   * failed write still blocks the entire registry, including pinned contexts. */
  private mutationAffects(id:string,accountId:string,pinned:boolean):boolean{
    return [...this.pendingMutations].some(({scope,authority})=>(!pinned||authority)&&
      (scope.id===undefined||scope.id===id)&&(scope.accountId===undefined||scope.accountId===accountId))
  }
  /** Return desired authorized scope, not proof of native activation. */
  desired(id:string,accountId:string,liveUrl:string):BrowserDescriptor|null{
    if(this.unavailable||!isBrowserExtensionId(id)||!isBrowserAccountId(accountId)||this.mutationAffects(id,accountId,false))return null
    const e=this.state.entries.find(entry=>entry.descriptor.id===id)
    return e?this.authorized(e,e.descriptor,accountId,liveUrl):null
  }
  /** Only a main-owned live slot (or explicitly reviewed rollback selection) may
   * supply a pinned descriptor. Never expose this as an IPC argument. */
  desiredPinned(raw:BrowserDescriptor,accountId:string,liveUrl:string):BrowserDescriptor|null{
    if(this.unavailable||!isBrowserAccountId(accountId))return null
    try{
      const d=parseDescriptor(raw,this.allowLoopback),e=this.state.entries.find(entry=>entry.descriptor.id===d.id)
      if(this.mutationAffects(d.id,accountId,true)||!e||d.gameId!==e.descriptor.gameId||d.scope.origin!==e.descriptor.scope.origin||
         compareVersions(d.version,e.descriptor.version)>0)return null
      return this.authorized(e,d,accountId,liveUrl)
    }catch{return null}
  }
  private authorized(e:Entry,d:BrowserDescriptor,accountId:string,liveUrl:string):BrowserDescriptor|null{
    if(!e.globalEnabled||!this.reviewed(d))return null
    const g=e.grants.find(grant=>grant.accountId===accountId)
    if(!g||g.policyDigest!==d.policyDigest||g.gameId!==d.gameId||g.origin!==d.scope.origin)return null
    try{
      const identity=this.options.getAccount(accountId)
      return identity&&identity.account.id===accountId&&accountEligible(d.scope,identity.account,identity.tab,liveUrl)?d:null
    }catch{return null}
  }
}
