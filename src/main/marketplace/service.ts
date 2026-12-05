import type { KeyObject } from 'node:crypto'
import type { MarketplaceCatalog } from '@shared/marketplace/catalog'
import { MarketplaceDisk, type StoredMarketplace } from './disk'
import { advanceMarketplaceHistory, emptyMarketplaceHistory } from './history'
import { authenticateMarketplaceBundle } from './trust'
import { MarketplaceTransportError, requestMarketplaceBundle } from './transport'

export const marketplaceRefreshSeconds=6*3600
export type MarketplaceStatus='unconfigured'|'unavailable'|'fresh'|'offline-fresh'|'expired'|'clock-rollback'|'rejected'|'storage-error'
export type MarketplaceView=Readonly<{status:MarketplaceStatus;catalog:MarketplaceCatalog|null;catalogDigest:string|null;revokedDigests:readonly string[];checkedAt:number|null;fresh:boolean}>
// No IPC, package access or authorization here. CM3 will schedule refresh and expose
// read-only results; CM4 must recheck the exact trusted digest before install/update.
export class MarketplaceCatalogService{
  private readonly disk:MarketplaceDisk|null
  private stored:StoredMarketplace|null=null
  private loaded=false
  private broken=false
  private network:'ok'|'offline'|'rejected'='ok'
  private lastAttempt=0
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
      now<Math.max(s?.observedAt??0,this.lastAttempt)?'clock-rollback':s&&now>=s.bundle.catalog.expiresAt?'expired':
      this.network==='rejected'?'rejected':!s?'unavailable':this.network==='offline'?'offline-fresh':'fresh'
    const catalog=this.broken?null:s?.bundle.catalog??null
    return Object.freeze({status,catalog,catalogDigest:catalog?s!.bundle.catalogDigest:null,checkedAt:s?.acceptedAt??null,
      revokedDigests:Object.freeze(s?.history.revocations.map(r=>r.sha256)??[]),fresh:status==='fresh'||status==='offline-fresh'})
  }
  private async prepare():Promise<number>{
    const now=this.clock()
    if(!Number.isSafeInteger(now)||now<=0){this.broken=true;return 0}
    if(!this.disk||this.broken)return now
    try{
      if(!this.loaded){this.stored=await this.disk.load();this.loaded=true}
      if(this.stored&&now>this.stored.observedAt){
        await this.disk.observe(now);this.stored={...this.stored,observedAt:now}
      }
    }catch{this.broken=true}
    return now
  }
  inspect():Promise<MarketplaceView>{return this.serial(async()=>this.view(await this.prepare()))}
  refresh(force=false):Promise<MarketplaceView>{
    if(this.inFlight)return this.inFlight
    const p=this.serial(async()=>{
      let now=await this.prepare()
      if(!this.disk||!this.root||this.broken||now<Math.max(this.stored?.observedAt??0,this.lastAttempt))return this.view(now)
      const last=Math.max(this.lastAttempt,this.stored?.acceptedAt??0)
      if(!force&&last&&now-last<marketplaceRefreshSeconds)return this.view(now)
      this.lastAttempt=now
      let wire:Buffer
      try{wire=await requestMarketplaceBundle(this.fetcher)}
      catch(error){this.network=error instanceof MarketplaceTransportError?'rejected':'offline';return this.view(await this.prepare())}
      now=await this.prepare()
      if(this.broken||now<Math.max(this.stored?.observedAt??0,this.lastAttempt))return this.view(now)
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

// No production root has been provisioned. CM5 must replace this explicit
// disabled configuration with a reviewed, application-pinned public anchor.
// Never obtain an anchor from the catalog, disk, renderer or environment.
export function createMarketplaceCatalogService(profileDirectory:string):MarketplaceCatalogService{
  return new MarketplaceCatalogService(profileDirectory,null)
}
