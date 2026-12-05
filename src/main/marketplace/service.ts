import type {PackageIdentity,PackageProvenance,PackageOperation} from '@shared/marketplace/policy'
import type { KeyObject } from 'node:crypto'
import {createPinnedMarketplaceRoot} from './productionRoot'
import type { MarketplaceStatus, MarketplaceView } from '@shared/marketplace/view'
export type { MarketplaceStatus, MarketplaceView } from '@shared/marketplace/view'
import { MarketplaceDisk, type StoredMarketplace } from './disk'
import { advanceMarketplaceHistory, emptyMarketplaceHistory, type MarketplaceHistory } from './history'
import { authenticateMarketplaceBundle } from './trust'
import { MarketplaceTransportError, requestMarketplaceBundle } from './transport'

export const marketplaceRefreshSeconds=6*3600
// Main-owned trust state and runtime policy. CM4 serializes installation with refresh.
// All package bytes remain in the bounded registry; this service owns metadata only.
export class MarketplaceCatalogService{
  private readonly disk:MarketplaceDisk|null
  private stored:StoredMarketplace|null=null
  private loaded=false
  private broken=false
  private network:'ok'|'offline'|'rejected'='ok'
  private lastAttempt=0
  private maxClock=0
  private policyIndex:{history:MarketplaceHistory;revokedDigests:Set<string>;revokedVersions:Set<string>;releases:Map<string,string>}|null=null
  get configured(){return this.root!==null}
  private clockNow(){
    const now=this.clock()
    if(Number.isSafeInteger(now)&&now>0)this.maxClock=Math.max(this.maxClock,now)
    return now
  }
  private index(history:MarketplaceHistory){
    if(this.policyIndex?.history!==history){
      this.policyIndex={history,revokedDigests:new Set(history.revocations.map(r=>r.sha256)),
        revokedVersions:new Set(history.revocations.map(r=>r.id+'@'+r.version)),
        releases:new Map(history.releases.map(r=>[r.id+'@'+r.version,r.sha256]))}
    }
    return this.policyIndex
  }
  private tail:Promise<unknown>=Promise.resolve()
  private inFlight:Promise<MarketplaceView>|null=null
  constructor(dir:string,private readonly root:KeyObject|null,private readonly clock=()=>Math.floor(Date.now()/1000),private readonly fetcher:typeof fetch=fetch){
    this.disk=root?new MarketplaceDisk(dir,root):null
  }
  private serial<T>(work:()=>Promise<T>):Promise<T>{
    const p=this.tail.then(work,work);this.tail=p.then(()=>undefined,()=>undefined);return p
  }
  private view(now:number):MarketplaceView{
    const s=this.stored
    const status:MarketplaceStatus=!this.root?'unconfigured':this.broken?'storage-error':
      now<Math.max(s?.observedAt??0,this.lastAttempt,this.maxClock)?'clock-rollback':s&&now>=s.bundle.catalog.expiresAt?'expired':
      this.network==='rejected'?'rejected':!s?'unavailable':this.network==='offline'?'offline-fresh':'fresh'
    const catalog=this.broken?null:s?.bundle.catalog??null
    return Object.freeze({status,catalog,catalogDigest:catalog?s!.bundle.catalogDigest:null,checkedAt:s?.acceptedAt??null,
      revokedDigests:Object.freeze(s?.history.revocations.map(r=>r.sha256)??[]),fresh:status==='fresh'||status==='offline-fresh'})
  }
  private async prepare():Promise<number>{
    const now=this.clockNow()
    if(!Number.isSafeInteger(now)||now<=0){this.broken=true;return 0}
    if(!this.disk||this.broken)return now
    try{
      if(!this.loaded){this.stored=await this.disk.load();this.loaded=true}
      if(this.stored&&this.maxClock>this.stored.observedAt){
        await this.disk.observe(this.maxClock);this.stored={...this.stored,observedAt:this.maxClock}
      }
    }catch{this.broken=true}
    return now
  }
  currentCatalogFresh(digest:string):boolean{
    const now=this.clockNow(),s=this.stored
    return !!s&&!this.broken&&Number.isSafeInteger(now)&&now>=Math.max(s.observedAt,this.lastAttempt,this.maxClock)&&now<s.bundle.catalog.expiresAt&&this.network!=='rejected'&&s.bundle.catalogDigest===digest
  }
  packageAllowed(pkg:PackageIdentity,source:PackageProvenance,operation:PackageOperation):boolean{
    if(this.broken||this.root&&!this.loaded)return false
    if(!this.root)return source==='local-unverified'
    const s=this.stored
    const index=s?this.index(s.history):null,identity=pkg.manifest.id+'@'+pkg.manifest.version
    if(index?.revokedDigests.has(pkg.digest)||index?.revokedVersions.has(identity))return false
    const knownDigest=index?.releases.get(identity)
    if(knownDigest&&knownDigest!==pkg.digest)return false
    const known=knownDigest===pkg.digest
    if(source!=='local-unverified'&&(!known||(source==='marketplace-official')!==pkg.manifest.id.startsWith('idleproject.')))return false
    if(source==='local-unverified'&&!known)return true
    if(!s)return false
    const now=this.clockNow()
    if(!Number.isSafeInteger(now)||now<Math.max(s.observedAt,this.lastAttempt,this.maxClock))return false
    const sensitive=pkg.manifest.permissions.some(p=>p!=='panel.render')
    return operation==='runtime'&&!sensitive||this.currentCatalogFresh(s.bundle.catalogDigest)
  }
  withFreshCatalog<T>(digest:string,work:(view:MarketplaceView)=>Promise<T>):Promise<T>{
    return this.serial(async()=>{
      const view=this.view(await this.prepare())
      if(!view.fresh||view.catalogDigest!==digest||!this.currentCatalogFresh(digest))throw Error('stale catalog')
      return work(view)
    })
  }
  inspect():Promise<MarketplaceView>{return this.serial(async()=>this.view(await this.prepare()))}
  refresh(force=false):Promise<MarketplaceView>{
    if(this.inFlight)return this.inFlight
    const p=this.serial(async()=>{
      let now=await this.prepare()
      if(!this.disk||!this.root||this.broken||now<Math.max(this.stored?.observedAt??0,this.lastAttempt,this.maxClock))return this.view(now)
      const last=Math.max(this.lastAttempt,this.stored?.acceptedAt??0)
      if(!force&&last&&now-last<marketplaceRefreshSeconds)return this.view(now)
      this.lastAttempt=now
      let wire:Buffer
      try{wire=await requestMarketplaceBundle(this.fetcher)}
      catch(error){this.network=error instanceof MarketplaceTransportError?'rejected':'offline';return this.view(await this.prepare())}
      now=await this.prepare()
      if(this.broken||now<Math.max(this.stored?.observedAt??0,this.lastAttempt,this.maxClock))return this.view(now)
      let next,history
      try{
        next=authenticateMarketplaceBundle(wire,this.root,now)
        history=advanceMarketplaceHistory(this.stored?.history??emptyMarketplaceHistory(),next)
      }catch{this.network='rejected';return this.view(now)}
      try{
        await this.disk.save(wire,now,history)
        this.stored={bundle:next,history,acceptedAt:now,observedAt:now}
        this.network='ok'
      }catch{this.broken=true}
      return this.view(now)
    })
    this.inFlight=p
    void p.then(()=>{if(this.inFlight===p)this.inFlight=null},()=>{if(this.inFlight===p)this.inFlight=null})
    return p
  }
}

// Only the reviewed application-pinned public anchor may authenticate production metadata.
// Verification profiles continue to use the explicitly disabled service.
export function createMarketplaceCatalogService(profileDirectory:string):MarketplaceCatalogService{
  return new MarketplaceCatalogService(profileDirectory,createPinnedMarketplaceRoot())
}
