import { createHash, type KeyObject } from 'node:crypto'
import { join } from 'node:path'
import { atomicWrite, readBounded } from '@shared/workspaceStore'
import { authenticateMarketplaceBundle, marketplaceTrustLimits, type AuthenticatedMarketplaceBundle } from './trust'
import { restoreMarketplaceHistory, type MarketplaceHistory } from './history'

export const marketplaceDiskLimit=8*1024*1024
type Marker={format:1;slot:0|1;sha256:string;observedAt:number}
export type StoredMarketplace=Readonly<{bundle:AuthenticatedMarketplaceBundle;history:MarketplaceHistory;acceptedAt:number;observedAt:number}>
const hash=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex')
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0
const fields=(v:unknown,keys:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const missing=(e:unknown)=>(e as NodeJS.ErrnoException)?.code==='ENOENT'
async function optional(path:string,limit:number){try{return await readBounded(path,limit)}catch(e){if(missing(e))return null;throw e}}
function parse(bytes:Buffer):unknown{return JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes))}
function markerText(m:Marker){return JSON.stringify({...m,checksum:hash(JSON.stringify(m))})}

// Single-writer store inside the app-owned profile. Commit inactive slot first,
// then atomically replace the pointer. Never recover by silently loading an older slot.
export class MarketplaceDisk{
  private marker:Marker|null=null
  private loaded=false
  constructor(private readonly dir:string,private readonly root:KeyObject){}
  private get pointer(){return join(this.dir,'marketplace-pointer.json')}
  private slot(n:0|1){return join(this.dir,'marketplace-slot-'+n+'.json')}
  async load():Promise<StoredMarketplace|null>{
    if(this.loaded)throw Error('Marketplace store already loaded')
    const bytes=await optional(this.pointer,1024)
    if(!bytes){
      // Orphaned slot is evidence of a previous/incomplete commit, not a fresh profile.
      if(await optional(this.slot(0),marketplaceDiskLimit)||await optional(this.slot(1),marketplaceDiskLimit))throw Error('Marketplace pointer missing')
      this.loaded=true;return null
    }
    const m=parse(bytes)
    if(!fields(m,['format','slot','sha256','observedAt','checksum'])||m.format!==1||(m.slot!==0&&m.slot!==1)||typeof m.sha256!=='string'||!/^[a-f0-9]{64}$/.test(m.sha256)||!time(m.observedAt))throw Error('Invalid marketplace pointer')
    const marker:Marker={format:1,slot:m.slot,sha256:m.sha256,observedAt:m.observedAt}
    if(m.checksum!==hash(JSON.stringify(marker)))throw Error('Marketplace pointer checksum mismatch')
    const record=await readBounded(this.slot(marker.slot),marketplaceDiskLimit)
    if(hash(record)!==marker.sha256)throw Error('Marketplace cache checksum mismatch')
    const raw=parse(record)
    if(!fields(raw,['format','wire','acceptedAt','history'])||raw.format!==1||!time(raw.acceptedAt)||raw.acceptedAt>marker.observedAt||typeof raw.wire!=='string'||raw.wire.length>Math.ceil(marketplaceTrustLimits.bundleBytes/3)*4)throw Error('Invalid marketplace cache')
    const wire=Buffer.from(raw.wire,'base64')
    if(wire.toString('base64')!==raw.wire||wire.length>marketplaceTrustLimits.bundleBytes)throw Error('Invalid marketplace wire')
    const bundle=authenticateMarketplaceBundle(wire,this.root,raw.acceptedAt)
    const history=restoreMarketplaceHistory(raw.history,bundle)
    this.marker=marker;this.loaded=true
    return {bundle,history,acceptedAt:raw.acceptedAt,observedAt:marker.observedAt}
  }
  async save(wire:Buffer,acceptedAt:number,history:MarketplaceHistory):Promise<void>{
    if(!this.loaded||!time(acceptedAt)||acceptedAt<(this.marker?.observedAt??0))throw Error('Invalid marketplace commit')
    const bundle=authenticateMarketplaceBundle(wire,this.root,acceptedAt)
    restoreMarketplaceHistory(history,bundle)
    const record=Buffer.from(JSON.stringify({format:1,wire:wire.toString('base64'),acceptedAt,history}))
    if(record.length>marketplaceDiskLimit)throw Error('Marketplace cache capacity reached')
    const slot=this.marker?.slot===0?1:0
    const next:Marker={format:1,slot,sha256:hash(record),observedAt:acceptedAt}
    await atomicWrite(this.slot(slot),record)
    await atomicWrite(this.pointer,markerText(next))
    this.marker=next
  }
  async observe(now:number):Promise<void>{
    if(!this.loaded||!time(now))throw Error('Invalid marketplace clock')
    if(!this.marker||now<=this.marker.observedAt)return
    const next={...this.marker,observedAt:now}
    await atomicWrite(this.pointer,markerText(next))
    this.marker=next
  }
}
