import { join } from 'node:path'
import { readBounded } from '@shared/workspaceStore'
import type { CatalogImage } from '@shared/catalog/types'
import { ArtworkQueue } from '@shared/catalog/artworkQueue'
import { CatalogDisk, IMAGE_LIMIT } from './disk'
import { CatalogEngine, RETRY } from './engine'
import { requestAsset } from './transport'
import { verifyRaster } from './raster'

type Asset = Extract<CatalogImage,{kind:'asset'}>
export class CatalogImages {
  private readonly queue = new ArtworkQueue(4,256)
  private readonly attempts = new Map<string,number>()
  constructor(private readonly engine:CatalogEngine,private readonly disk:CatalogDisk,
    private readonly appRoot:string,private readonly request=requestAsset,private readonly now=Date.now,
    private readonly online=true) {}
  async get(id:string):Promise<string|null> {
    const asset = await this.asset(id)
    if (!asset) return null
    const key=asset.path+':'+asset.sha256
    const work=this.queue.acquire(key,async()=>{
      // A refresh may withdraw an entry while its image waits for a worker.
      const approved=(await this.engine.snapshot()).catalog.entries.some(entry =>
        entry.enabled && entry.image?.kind==='asset' && entry.image.path===asset.path && entry.image.sha256===asset.sha256)
      return approved ? this.load(asset,key) : null
    })
    try {
      const result=await work.result
      const current=await this.asset(id)
      return current?.sha256===asset.sha256 && current.path===asset.path ? result : null
    } finally { work.release() }
  }
  private async asset(id:string):Promise<Asset|null> {
    const entry=(await this.engine.snapshot()).catalog.entries.find(e=>e.id===id && e.enabled)
    return entry?.image?.kind==='asset'?entry.image:null
  }
  private uri(bytes:Buffer|null,asset:Asset):string|null {
    if (!bytes) return null
    const mime=verifyRaster(bytes,asset.path,asset.sha256)
    return mime?'data:'+mime+';base64,'+bytes.toString('base64'):null
  }
  private async load(asset:Asset,key:string):Promise<string|null> {
    const bundled=await readBounded(join(this.appRoot,asset.path),IMAGE_LIMIT).catch(()=>null)
    const local=this.uri(bundled,asset) ?? this.uri(await this.disk.readImage(asset.sha256),asset)
    if (local || !this.online) return local
    const now=this.now(), previous=this.attempts.get(key)
    if (previous!==undefined && now>=previous && now-previous<RETRY) return null
    if (this.attempts.size>=256) {
      for (const [k,t] of this.attempts) if (now-t>=RETRY || now<t) this.attempts.delete(k)
      if (this.attempts.size>=256) return null
    }
    this.attempts.set(key,now)
    const bytes=await this.request(asset.path)
    const result=this.uri(bytes,asset)
    if (result) await this.disk.saveImage(asset.sha256,bytes).catch(()=>undefined)
    return result
  }
}
