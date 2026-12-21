import {accountBelongsToScope,accountEligible,compareVersions,isBrowserAccountId,type BrowserAccountIdentity,
  type BrowserTabIdentity,type BrowserDescriptor,type BrowserCommand,type BrowserCommandResult,type BrowserEntryStatus} from '@shared/browserExtensions/contract'
import {BrowserExtensionRegistry} from './registry'
import {BrowserExtensionUpdates,type UpdateCheck} from './updates'
import {BrowserExtensionLifecycle,type BrowserViewBinding,type Preparation} from './lifecycle'

type UpdateOptions=Parameters<typeof BrowserExtensionUpdates.open>[1]
export type BrowserCoordinatorConfig=Readonly<{root:string;updates:Omit<UpdateOptions,'source'|'onAuthorityChanged'>&{source:NonNullable<UpdateOptions['source']>}}>
export type PreferenceReopen=Readonly<{cancel():void;finish(allowed:()=>boolean):Promise<void>}>
type Hooks=Readonly<{
  getAccount(id:string):{account:BrowserAccountIdentity;tab:BrowserTabIdentity}|null
  closeDocument(binding:BrowserViewBinding):void
  prepareReopen?(binding:BrowserViewBinding):PreferenceReopen|null
  onFatal(durableBlock:boolean):void
}>

/** Main-owned, one-use recovery capability. Never serialized or accepted via IPC. */
export type BrowserRecoveryTicket=Readonly<{original:BrowserViewBinding;url:string;failed:BrowserDescriptor;prior:BrowserDescriptor;revision:number}>
export type BrowserPreparation=Readonly<{status:Preparation}>|Readonly<{status:'retry';ticket:BrowserRecoveryTicket}>

/** Main-only owner of reviewed trust, preferences, staged versions and live
 * slots. No configuration is accepted from renderer, workspace or Mods. */
export class BrowserExtensionCoordinator{
  readonly lifecycle:BrowserExtensionLifecycle
  private readonly staged=new Map<string,BrowserDescriptor>()
  private readonly recoveryTickets=new WeakSet<BrowserRecoveryTicket>()
  private stageWork:Promise<boolean>|null=null
  private boundaryTail:Promise<unknown>=Promise.resolve()
  private stopScheduler:(()=>void)|null=null
  private paused=false
  private halted=false
  private installing=false
  private reopenEpoch=0
  private constructor(private readonly updates:BrowserExtensionUpdates,private readonly registry:BrowserExtensionRegistry,
    private readonly hooks:Hooks,allowLoopback:boolean){
    this.lifecycle=new BrowserExtensionLifecycle({allowLoopback,
      desired:(accountId,url)=>this.desired(accountId,url),
      authorizedPinned:(d,accountId,url)=>!this.paused&&!this.halted&&this.registry.desiredPinned(d,accountId,url)!==null,
      verify:d=>this.updates.verifyForActivation(d)})
  }
  static async open(config:BrowserCoordinatorConfig|null,hooks:Hooks):Promise<BrowserExtensionCoordinator|null>{
    if(!config)return null // No directory creation, source request or session binding.
    // open() loads durable trust only; invalidation callbacks begin on checks.
    const updates=await BrowserExtensionUpdates.open(config.root,{...config.updates,onAuthorityChanged:()=>coordinator.revalidate()})
    const registry=await BrowserExtensionRegistry.open(config.root,{allowLoopback:config.updates.allowLoopback,getAccount:hooks.getAccount,
      isReviewed:d=>updates.isReviewed(d),isLatest:d=>updates.latest(d.id)?.digest===d.digest})
    const coordinator=new BrowserExtensionCoordinator(updates,registry,hooks,config.updates.allowLoopback===true)
    return coordinator
  }
  private fatal():void{
    if(this.halted)return
    this.halted=true;this.stopScheduler?.();this.stopScheduler=null
    const durableBlock=this.updates.blockForFatalTeardown()
    // Retry destruction of any still-live retired contexts, including other slots.
    try{this.lifecycle.retireUnauthorized(this.hooks.closeDocument)}catch{/* fatal handler owns process shutdown */}
    this.hooks.onFatal(durableBlock)
  }
  revalidate(onRetiring?:(binding:BrowserViewBinding)=>void):void{
    try{this.lifecycle.retireUnauthorized(binding=>{
      try{onRetiring?.(binding)}catch{/* recreation is optional, destruction is not */}
      this.hooks.closeDocument(binding)
    })}catch{
      this.fatal();throw Error('Browser extension context teardown failed')
    }
  }
  private async mutate(operation:()=>Promise<void>,preference?:Readonly<{id:string;accountId?:string}>):Promise<void>{
    if(this.halted)throw Error('Browser extension authority halted')
    const targets=preference&&this.hooks.prepareReopen?new Set(this.lifecycle.activeBindings(preference.id,preference.accountId)):null
    const reopen:PreferenceReopen[]=[]
    const epoch=this.reopenEpoch,indexRevision=this.updates.snapshot().revision
    // Registry marks the affected authority pending synchronously. Invalidate
    // native documents before the first await; still settle a queued write.
    const pending=operation(),revision=this.registry.revision
    const allowed=()=>!this.paused&&!this.halted&&epoch===this.reopenEpoch&&revision===this.registry.revision&&
      !this.registry.snapshot().blocked&&this.updates.snapshot().revision===indexRevision&&this.updates.stableForReopen()
    try{
      try{this.revalidate(binding=>{
        if(targets?.delete(binding)){
          const action=this.hooks.prepareReopen?.(binding)
          if(action)reopen.push(action)
        }
      })}finally{
        try{await pending}finally{this.revalidate()}
      }
      // Only explicit ordinary preference commands opt in. Destructive
      // workspace actions/authority changes never request replacement.
      await Promise.all(reopen.map(async action=>{
        if(!allowed()){action.cancel();return}
        try{await action.finish(allowed)}catch{action.cancel()}
      }))
    }catch(error){
      for(const action of reopen)action.cancel()
      throw error
    }
  }
  private currentStage(d:BrowserDescriptor):BrowserDescriptor|null{
    const next=this.staged.get(d.id)
    return next&&this.updates.latest(d.id)?.digest===next.digest&&this.updates.isReviewed(next)&&compareVersions(next.version,d.version)>0?next:null
  }
  private result(status:Exclude<BrowserCommandResult['status'],'unconfigured'>):BrowserCommandResult{
    const state=this.registry.snapshot()
    const entries:BrowserEntryStatus[]=state.entries.map(e=>({descriptor:e.descriptor,globalEnabled:e.globalEnabled,
      reviewed:!this.halted&&this.updates.isReviewed(e.descriptor),stagedVersion:this.currentStage(e.descriptor)?.version??null,
      grants:e.grants.map(g=>({accountId:g.accountId,policyDigest:g.policyDigest,native:this.lifecycle.nativeStatus(g.accountId,e.descriptor.id)}))}))
    return {status:this.halted||state.blocked||this.updates.snapshot().blocked?'blocked':status,entries}
  }
  private stageReviewed():Promise<boolean>{
    if(this.stageWork)return this.stageWork
    if(this.paused||this.halted)return Promise.resolve(false)
    const run=(async()=>{
      let ok=true
      for(const {descriptor} of this.registry.snapshot().entries){
        if(this.paused||this.halted)return false
        const next=this.updates.latest(descriptor.id)
        if(!next||compareVersions(next.version,descriptor.version)<=0||this.currentStage(descriptor))continue
        try{
          const staged=await this.updates.stageLatest(descriptor.id,descriptor)
          if(!this.paused&&!this.halted&&this.updates.latest(staged.id)?.digest===staged.digest)this.staged.set(staged.id,staged)
        }catch{ok=false}
      }
      return ok
    })().finally(()=>{this.stageWork=null})
    this.stageWork=run;return run
  }
  private protectedPackages():ReadonlySet<string>|null{
    const state=this.registry.snapshot()
    if(this.paused||this.halted||this.installing||this.stageWork||state.blocked||state.busy)return null
    const keep=new Set(this.lifecycle.retainedDigests())
    for(const {descriptor,grants} of state.entries){
      keep.add(descriptor.digest)
      for(const grant of grants)if(grant.lastGoodDigest)keep.add(grant.lastGoodDigest)
    }
    for(const descriptor of this.staged.values())keep.add(descriptor.digest)
    return keep
  }
  private async afterCheck(result:UpdateCheck):Promise<boolean>{
    if(result==='fresh'||result==='unchanged'){
      const staged=await this.stageReviewed()
      // Best effort cache maintenance must not turn a successful update check
      // into a failed one or prevent normal account navigation.
      await this.updates.pruneUnused(()=>this.protectedPackages()).catch(()=>0)
      return staged
    }
    return result==='rate-limited'
  }
  start():void{
    if(this.paused||this.halted||this.stopScheduler)return
    this.stopScheduler=this.updates.startScheduler(result=>{void this.afterCheck(result).catch(()=>undefined)})
  }
  pause():void{
    this.reopenEpoch++;this.paused=true;this.stopScheduler?.();this.stopScheduler=null;this.revalidate()
  }
  resume():void{
    if(this.halted)return
    this.paused=false;this.revalidate();this.start()
  }
  wake():void{
    if(this.halted||this.paused)return
    this.revalidate()
    void this.updates.check().then(result=>this.afterCheck(result)).catch(()=>undefined)
  }
  private desired(accountId:string,url:string):readonly BrowserDescriptor[]{
    if(this.paused||this.halted)return []
    return this.registry.snapshot().entries.flatMap(e=>{
      const desired=this.registry.desired(e.descriptor.id,accountId,url);return desired?[desired]:[]
    })
  }
  private rollbackFor(failed:BrowserDescriptor,accountId:string,url:string):BrowserDescriptor|null{
    if(this.paused||this.halted||this.registry.desired(failed.id,accountId,url)?.digest!==failed.digest)return null
    const prior=this.updates.rollbackCandidate(failed)
    if(!prior||this.registry.desiredPinned(prior,accountId,url)===null)return null
    const grant=this.registry.snapshot().entries.find(e=>e.descriptor.id===failed.id)?.grants.find(g=>g.accountId===accountId)
    return grant?.lastGoodDigest===prior.digest?prior:null
  }
  canRecover(ticket:BrowserRecoveryTicket):boolean{
    return this.recoveryTickets.has(ticket)&&!ticket.original.isAlive()&&ticket.revision===this.registry.revision&&
      this.lifecycle.canReleaseAccount(ticket.original.accountId)&&
      this.rollbackFor(ticket.failed,ticket.original.accountId,ticket.url)?.digest===ticket.prior.digest
  }
  /** Native readiness is recorded before leaving the blank document. Only a
   * genuine native load rejection, after verified cleanup, may mint a retry.
   * A retry requires a different blank document of the identical partition. */
  async prepareView(binding:BrowserViewBinding,url:string,ticket?:BrowserRecoveryTicket):Promise<BrowserPreparation>{
    const blank=()=>binding.isAlive()&&binding.isBlank()&&binding.isCurrent()&&binding.isOnlyView()&&binding.runtime.list().length===0
    const minted=ticket?this.recoveryTickets.delete(ticket):false
    if(this.paused||this.halted||!blank())return {status:'blocked'}
    let select:(()=>readonly BrowserDescriptor[])|undefined
    if(ticket){
      const eligible=()=>ticket.revision===this.registry.revision&&
        this.rollbackFor(ticket.failed,binding.accountId,url)?.digest===ticket.prior.digest
      if(!minted||ticket.original.isAlive()||ticket.original.key===binding.key||ticket.original.runtime.key!==binding.runtime.key||
        ticket.original.accountId!==binding.accountId||ticket.url!==url||!this.lifecycle.canReleaseAccount(binding.accountId)||!eligible())return {status:'blocked'}
      select=()=>{
        if(!eligible())throw Error('Browser extension recovery authority changed')
        return this.desired(binding.accountId,url).map(d=>d.id===ticket.failed.id?ticket.prior:d)
      }
    }
    const failures:BrowserDescriptor[]=[]
    const status=await this.lifecycle.prepare(binding,url,{select,onNativeFailure:d=>failures.push(d)})
    if(status==='active'){
      const ready=this.lifecycle.activeDescriptors(binding,url)
      if(!ready.length)return {status:'blocked'}
      try{await this.registry.recordLastGood(binding.accountId,url,ready)}catch{return {status:'blocked'}}
      finally{this.revalidate()}
      return {status:this.lifecycle.allowNavigation(binding,url)?'active':'blocked'}
    }
    if(status==='plain'&&!ticket&&failures.length===1&&blank()){
      const failed=failures[0],prior=this.rollbackFor(failed,binding.accountId,url)
      if(prior){
        const recovery=Object.freeze({original:binding,url,failed,prior,revision:this.registry.revision})
        this.recoveryTickets.add(recovery);return {status:'retry',ticket:recovery}
      }
    }
    return {status}
  }
  private candidates(accountId:string,url:string):readonly BrowserDescriptor[]{
    if(this.paused||this.halted)return []
    const identity=this.hooks.getAccount(accountId)
    if(!identity||identity.account.id!==accountId)return []
    return this.registry.snapshot().entries.flatMap(e=>{
      const next=this.currentStage(e.descriptor)
      if(!next||!e.globalEnabled||!e.grants.some(g=>g.accountId===accountId)||
        !accountEligible(next.scope,identity.account,identity.tab,url))return []
      return [next]
    })
  }
  needsBoundary(accountId:string,url:string):boolean{return this.candidates(accountId,url).length>0}
  /** Only the view owner can call this, while a fresh document is blank.
   * Promotions affect the registry pointer, never the already pinned views. */
  prepareBoundary(binding:BrowserViewBinding,url:string):Promise<void>{
    const valid=()=>!this.paused&&!this.halted&&binding.isAlive()&&binding.isBlank()&&binding.isCurrent()&&binding.isOnlyView()&&
      binding.runtime.list().length===0&&this.lifecycle.canReleaseAccount(binding.accountId)
    const run=this.boundaryTail.then(async()=>{
      if(!valid())throw Error('Browser extension reopen boundary unavailable')
      for(const next of this.candidates(binding.accountId,url)){
        if(!valid())throw Error('Stale browser extension reopen boundary')
        try{await this.registry.promote(next)}finally{this.revalidate()}
        if(this.staged.get(next.id)?.digest===next.digest)this.staged.delete(next.id)
      }
      if(!valid())throw Error('Stale browser extension reopen boundary')
    })
    this.boundaryTail=run.catch(()=>undefined);return run
  }
  async waitForRelease(accountId?:string):Promise<void>{
    const released=()=>accountId===undefined?this.lifecycle.idle():this.lifecycle.canReleaseAccount(accountId)
    const deadline=performance.now()+8000
    while(!released()){
      if(performance.now()>=deadline)throw Error('Browser extension session teardown pending')
      await new Promise(resolve=>setTimeout(resolve,25))
    }
  }
  async revokeAccount(accountId:string):Promise<void>{
    if(!isBrowserAccountId(accountId))return
    this.reopenEpoch++
    const state=this.registry.snapshot()
    if(state.blocked)throw Error('Browser extension registry blocked')
    if(state.busy||state.entries.some(e=>e.grants.some(g=>g.accountId===accountId)))await this.mutate(()=>this.registry.revokeAccount(accountId))
    else this.revalidate()
  }
  async revokeAll():Promise<void>{
    this.reopenEpoch++
    const state=this.registry.snapshot()
    if(state.blocked)throw Error('Browser extension registry blocked')
    if(state.busy||state.entries.some(e=>e.grants.length))await this.mutate(()=>this.registry.revokeAll())
    else this.revalidate()
  }
  async command(command:BrowserCommand):Promise<BrowserCommandResult>{
    if(command.kind==='list')return this.result('ok')
    if(this.halted||this.paused||this.registry.snapshot().blocked)return this.result('blocked')
    try{
      if(command.kind==='checkUpdates')return this.result(await this.afterCheck(await this.updates.check(true))?'ok':'error')
      const state=this.registry.snapshot(),entry=state.entries.find(e=>e.descriptor.id===command.id)
      if(command.kind==='install'){
        if(entry)return this.result('error')
        if(this.installing||this.stageWork)return this.result('busy')
        this.installing=true
        try{
          const next=await this.updates.stageLatest(command.id)
          if(this.paused||this.halted)return this.result('blocked')
          await this.mutate(()=>this.registry.install(next))
        }finally{this.installing=false}
      }else{
        if(!entry)return this.result('error')
        if(command.kind==='uninstall'){
          await this.mutate(()=>this.registry.uninstall(command.id),{id:command.id});this.staged.delete(command.id)
        }else if(command.kind==='setGlobal'){
          if(command.enabled&&!this.updates.isReviewed(entry.descriptor))return this.result('error')
          if(state.busy||command.enabled!==entry.globalEnabled)await this.mutate(()=>this.registry.setGlobal(command.id,command.enabled),command.enabled?undefined:{id:command.id})
        }else if(command.kind==='setAccount'){
          const grant=entry.grants.find(g=>g.accountId===command.accountId)
          if(command.enabled){
            const identity=this.hooks.getAccount(command.accountId),d=entry.descriptor
            if(!identity||identity.account.id!==command.accountId||!accountBelongsToScope(d.scope,identity.account,identity.tab)||
              !this.updates.isReviewed(d)||command.acknowledgedPolicyDigest!==d.policyDigest)return this.result('error')
            if(state.busy||grant?.policyDigest!==d.policyDigest)await this.mutate(()=>this.registry.setAccount(command.id,command.accountId,true,d.policyDigest))
          }else if(state.busy||grant)await this.mutate(()=>this.registry.setAccount(command.id,command.accountId,false),{id:command.id,accountId:command.accountId})
        }
      }
      return this.result('ok')
    }catch{return this.result('error')}
  }
}
