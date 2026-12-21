import {resolve} from 'node:path'
import {isBrowserAccountId,matchesScope,parseDescriptor,type BrowserDescriptor,type BrowserNativeState} from '@shared/browserExtensions/contract'

export type NativeExtensionInfo=Readonly<{id:string;version:string;path:string}>
export type NativeExtensionSession={
  readonly key:object
  list():readonly NativeExtensionInfo[]
  /** Must resolve only after native load and readiness; underlying load may not
   * be cancellable. Manager keeps the partition quarantined until it settles. */
  load(path:string,descriptor:BrowserDescriptor,signal:AbortSignal):Promise<NativeExtensionInfo>
  remove(id:string):void
}
export type BrowserViewBinding=Readonly<{
  key:object;accountId:string;runtime:NativeExtensionSession
  isAlive():boolean;isBlank():boolean;isCurrent():boolean;isOnlyView():boolean
}>
type Options=Readonly<{
  desired(accountId:string,url:string):readonly BrowserDescriptor[]
  verify(descriptor:BrowserDescriptor):Promise<string>
  /** Only for an already active native slot. New loads still use desired(). */
  authorizedPinned?(descriptor:BrowserDescriptor,accountId:string,url:string):boolean
  timeoutMs?:number
  allowLoopback?:boolean
}>
export type Preparation='plain'|'active'|'blocked'
type PreparationOptions=Readonly<{select?:()=>readonly BrowserDescriptor[];onNativeFailure?:(entry:BrowserDescriptor)=>void}>
type Slot={
  binding:BrowserViewBinding;target:string;descriptors:readonly BrowserDescriptor[]
  status:'preparing'|'active'|'retired'|'blocked';pending:boolean
  controller:AbortController;owned:Set<string>;verifiedPaths:Map<string,string>;select?:()=>readonly BrowserDescriptor[]
}
const samePath=(a:string,b:string)=>process.platform==='win32'?resolve(a).toLowerCase()===resolve(b).toLowerCase():resolve(a)===resolve(b)
const sameDescriptors=(a:readonly BrowserDescriptor[],b:readonly BrowserDescriptor[])=>a.length===b.length&&a.every((x,index)=>{
  const y=b[index]
  return x.id===y.id&&x.version===y.version&&x.digest===y.digest&&x.policyDigest===y.policyDigest
})
/** Owns only explicitly enrolled account partitions. No workspace mutation,
 * IPC, user-data deletion, or native network interception. The caller must
 * destroy/recreate the affected document after revocation; unload alone does
 * not erase previously injected MAIN scripts, CSS or DOM. */
export class BrowserExtensionLifecycle {
  private slots=new Map<string,Slot>()
  private readonly timeoutMs:number
  constructor(private readonly options:Options){
    this.timeoutMs=options.timeoutMs??8000
    if(!Number.isSafeInteger(this.timeoutMs)||this.timeoutMs<1||this.timeoutMs>30000)throw Error('Invalid extension readiness deadline')
  }
  private desired(accountId:string,url:string,select?:()=>readonly BrowserDescriptor[]):readonly BrowserDescriptor[]|null{
    try{
      if(!isBrowserAccountId(accountId))return null
      const candidates=select?select():this.options.desired(accountId,url)
      if(!Array.isArray(candidates)||candidates.length>16)return null
      const entries=candidates.map(item=>parseDescriptor(item,this.options.allowLoopback===true)).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
      if(new Set(entries.map(e=>e.id)).size!==entries.length||entries.some(e=>!matchesScope(e.scope,url)))return null
      return entries
    }catch{return null}
  }
  private empty(runtime:NativeExtensionSession):boolean{
    try{return runtime.list().length===0}catch{return false}
  }
  private ownsRuntime(binding:BrowserViewBinding):boolean{
    return ![...this.slots.values()].some(slot=>slot.binding.runtime.key===binding.runtime.key&&slot.binding.accountId!==binding.accountId)
  }
  private alive(binding:BrowserViewBinding):boolean{
    try{return binding.isAlive()}catch{return true}
  }
  private validBlank(binding:BrowserViewBinding):boolean{
    try{return binding.isAlive()&&binding.isCurrent()&&binding.isBlank()&&binding.isOnlyView()}catch{return false}
  }
  private valid(slot:Slot):boolean{
    if(slot.status!=='preparing'||slot.controller.signal.aborted||this.slots.get(slot.binding.accountId)!==slot||!this.validBlank(slot.binding))return false
    const desired=this.desired(slot.binding.accountId,slot.target,slot.select)
    return desired!==null&&sameDescriptors(slot.descriptors,desired)
  }
  private prune(slot:Slot):void{
    if(slot.status==='retired'&&!slot.pending&&!this.alive(slot.binding)&&this.empty(slot.binding.runtime)&&this.slots.get(slot.binding.accountId)===slot){
      this.slots.delete(slot.binding.accountId)
    }
  }
  private cleanup(slot:Slot):boolean{
    try{
      const runtime=slot.binding.runtime
      for(const id of slot.owned){
        if(runtime.list().some(e=>e.id===id))runtime.remove(id)
      }
      return this.empty(runtime)
    }catch{return false}
  }
  needsPreparation(accountId:string,url:string):boolean{
    const existing=this.slots.get(accountId)
    if(existing)this.prune(existing)
    const desired=this.desired(accountId,url)
    return this.slots.has(accountId)||desired===null||desired.length>0
  }
  /** Call only for a freshly created, still blank account document. A blocked
   * result is never permission to navigate or retry on the same live view. */
  async prepare(binding:BrowserViewBinding,url:string,options:PreparationOptions={}):Promise<Preparation>{
    const previous=this.slots.get(binding.accountId)
    if(previous)this.prune(previous)
    const desired=this.desired(binding.accountId,url,options.select)
    if(this.slots.has(binding.accountId)||!this.ownsRuntime(binding)||desired===null)return 'blocked'
    if(!this.empty(binding.runtime))return 'blocked'
    if(!desired.length)return 'plain'
    if(!this.validBlank(binding))return 'blocked'
    const slot:Slot={binding,target:url,descriptors:desired,status:'preparing',pending:true,controller:new AbortController(),owned:new Set(),verifiedPaths:new Map(),select:options.select}
    this.slots.set(binding.accountId,slot)
    const run=async():Promise<Preparation>=>{
      let nativeFailure:BrowserDescriptor|null=null
      try{
        for(const entry of desired){
          if(!this.valid(slot))throw Error('Stale preparation')
          const path=await this.options.verify(entry)
          if(!this.valid(slot)||!path)throw Error('Stale verified package')
          // No pre-existing registered extension is accepted as our own.
          const existing=binding.runtime.list()
          if(existing.some(e=>!slot.owned.has(e.id))||existing.some(e=>e.id===entry.id))throw Error('Unexpected native registry')
          slot.owned.add(entry.id)
          let actual:NativeExtensionInfo
          try{actual=await binding.runtime.load(path,entry,slot.controller.signal)}catch(error){
            if(this.valid(slot))nativeFailure=entry
            throw error
          }
          slot.owned.add(actual.id)
          if(!this.valid(slot)||actual.id!==entry.id||actual.version!==entry.version||!samePath(actual.path,path))throw Error('Native identity mismatch')
          const registered=binding.runtime.list()
          if(registered.length!==slot.owned.size||registered.some(e=>!slot.owned.has(e.id))||
             !registered.some(e=>e.id===entry.id&&e.version===entry.version&&samePath(e.path,path)))throw Error('Native registry mismatch')
          slot.verifiedPaths.set(entry.id,path)
        }
        if(!this.valid(slot))throw Error('Stale activation')
        slot.status='active'
        return 'active'
      }catch{
        const safe=this.cleanup(slot)
        // Initial blank, verified unload, no timeout or revocation: ordinary
        // browser may proceed without extensions. Never clear partition data.
        if(safe&&slot.status==='preparing'&&!slot.controller.signal.aborted&&this.validBlank(binding)){
          if(this.slots.get(binding.accountId)===slot)this.slots.delete(binding.accountId)
          if(nativeFailure)options.onNativeFailure?.(nativeFailure)
          return 'plain'
        }
        if(slot.status!=='retired')slot.status='blocked'
        return 'blocked'
      }finally{
        slot.pending=false
        if(slot.status==='retired')this.prune(slot)
      }
    }
    let timer:ReturnType<typeof setTimeout>|undefined
    const deadline=new Promise<Preparation>(resolveDeadline=>{
      timer=setTimeout(()=>{
        if(slot.status==='preparing'){
          slot.status='blocked';slot.controller.abort();this.cleanup(slot)
        }
        resolveDeadline('blocked')
      },this.timeoutMs)
    })
    try{return await Promise.race([run(),deadline])}finally{if(timer)clearTimeout(timer)}
  }
  retainedDigests():readonly string[]{
    return [...this.slots.values()].flatMap(slot=>slot.descriptors.map(d=>d.digest))
  }
  activeBindings(id:string,accountId?:string):readonly BrowserViewBinding[]{
    return [...this.slots.values()].filter(slot=>slot.status==='active'&&
      (accountId===undefined||slot.binding.accountId===accountId)&&slot.descriptors.some(d=>d.id===id)&&
      this.allowNavigation(slot.binding,slot.target)).map(slot=>slot.binding)
  }
  activeDescriptors(binding:BrowserViewBinding,url:string):readonly BrowserDescriptor[]{
    const slot=this.slots.get(binding.accountId)
    return slot?.binding===binding&&slot.status==='active'&&this.allowNavigation(binding,url)?slot.descriptors:[]
  }
  /** Synchronous gate for app-driven and renderer-driven main navigation. */
  allowNavigation(binding:BrowserViewBinding,url:string):boolean{
    const slot=this.slots.get(binding.accountId)
    if(!slot)return this.ownsRuntime(binding)&&this.empty(binding.runtime)
    if(slot.binding.key!==binding.key||slot.status!=='active')return false
    try{
      if(!binding.isAlive()||!binding.isCurrent()||!binding.isOnlyView())return false
      const registered=binding.runtime.list()
      if(registered.length!==slot.descriptors.length||slot.descriptors.some(entry=>{
        const path=slot.verifiedPaths.get(entry.id)
        return !path||!registered.some(e=>e.id===entry.id&&e.version===entry.version&&samePath(e.path,path))
      }))return false
    }catch{return false}
    if(this.options.authorizedPinned){
      try{return slot.descriptors.every(entry=>matchesScope(entry.scope,url)&&this.options.authorizedPinned!(entry,binding.accountId,url)===true)}catch{return false}
    }
    const desired=this.desired(binding.accountId,url)
    return desired!==null&&sameDescriptors(slot.descriptors,desired)&&slot.descriptors.every(entry=>matchesScope(entry.scope,url))
  }
  allowPopup(binding:BrowserViewBinding):boolean{
    return !this.slots.has(binding.accountId)&&this.ownsRuntime(binding)&&this.empty(binding.runtime)
  }
  restricted(binding:BrowserViewBinding):boolean{
    return this.slots.has(binding.accountId)||!this.ownsRuntime(binding)||!this.empty(binding.runtime)
  }
  /** Invalidate synchronously. Even if removal succeeds, stale document remains
   * restricted until it is actually destroyed. Late loads are cleaned by run(). */
  retire(binding:BrowserViewBinding):boolean{
    const slot=this.slots.get(binding.accountId)
    if(!slot||slot.binding.key!==binding.key)return this.ownsRuntime(binding)&&this.empty(binding.runtime)
    slot.status='retired';slot.controller.abort()
    const safe=this.cleanup(slot)
    this.prune(slot)
    return safe&&!slot.pending
  }
  /** Recheck owned slots when the main authority changes. The caller must
   * request document destruction synchronously, not merely hide the view.
   * The account remains quarantined until native destruction actually settles. */
  retireUnauthorized(closeDocument:(binding:BrowserViewBinding)=>void):readonly string[]{
    const invalid=[...this.slots.values()].filter(slot=>slot.status==='preparing'?!this.valid(slot):
      slot.status==='active'?!this.allowNavigation(slot.binding,slot.target):this.alive(slot.binding))
    // Invalidate every affected slot before any caller-controlled teardown.
    for(const slot of invalid)this.retire(slot.binding)
    let teardownFailed=false
    for(const slot of invalid){
      try{closeDocument(slot.binding)}catch{teardownFailed=true}
      this.prune(slot)
    }
    if(teardownFailed)throw Error('Browser extension document teardown incomplete')
    return invalid.map(slot=>slot.binding.accountId)
  }
  nativeStatus(accountId:string,id:string):BrowserNativeState{
    const slot=this.slots.get(accountId)
    if(!slot||!slot.descriptors.some(d=>d.id===id))return 'inactive'
    if(slot.status==='preparing')return 'pending'
    return slot.status==='active'&&this.allowNavigation(slot.binding,slot.target)?'active':'blocked'
  }
  canReleaseAccount(accountId:string):boolean{
    const slot=this.slots.get(accountId)
    if(slot)this.prune(slot)
    return !this.slots.has(accountId)
  }
  idle():boolean{
    for(const slot of [...this.slots.values()])this.prune(slot)
    return this.slots.size===0
  }
  retireAll():boolean{
    let safe=true
    for(const slot of [...this.slots.values()])if(!this.retire(slot.binding))safe=false
    return safe
  }
}
