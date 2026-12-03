import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CatalogEngine, type CatalogTransport, TTL, RETRY } from '../../main/catalog/engine'
import { CatalogImages } from '../../main/catalog/images'
import { CatalogDisk } from '../../main/catalog/disk'
import { requestCatalog, requestAsset } from '../../main/catalog/transport'
import { rasterInfo, verifyRaster } from '../../main/catalog/raster'
import { CATALOG_REMOTE_URL } from './types'
import { createHash } from 'node:crypto'

const raw = (revision: number) => JSON.stringify({ schemaVersion: 1, revision, entries: [] })
const bytes = (value: string) => Buffer.from(value)
const response = (revision: number, etag = '"one"') => ({ kind: 'data' as const, bytes: bytes(raw(revision)), etag })
const fixture = async (run: (root: string) => Promise<void>) => {
  const root = await mkdtemp(join(tmpdir(), 'idle-catalog-test-'))
  try { await run(root) } finally { await rm(root, { recursive: true, force: true }) }
}
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwSGgAAAIEASHL15SiAAAAAElFTkSuQmCC', 'base64')
const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex')

describe('hybrid catalog engine', () => {
  it('serves bundle offline and preserves cache on network failure', () => fixture(async root => {
    const disk = new CatalogDisk(root)
    const request = vi.fn<CatalogTransport>().mockRejectedValue(new Error('offline'))
    const engine = new CatalogEngine(raw(0), disk, request, () => 1000)
    expect((await engine.snapshot()).source).toBe('bundled')
    expect(await engine.refresh(false)).toMatchObject({ source: 'bundled', state: 'error', error: 'network', catalog: { revision: 0 } })
    expect(request).toHaveBeenCalledTimes(1)
  }))
  it('persists a validated newer revision, reuses ETag, and respects TTL', () => fixture(async root => {
    let now = 1000
    const disk = new CatalogDisk(root)
    const request = vi.fn<CatalogTransport>().mockResolvedValueOnce(response(2)).mockResolvedValueOnce({ kind: 'unchanged' })
    const engine = new CatalogEngine(raw(0), disk, request, () => now)
    expect((await engine.refresh(false)).catalog.revision).toBe(2)
    const restarted = new CatalogEngine(raw(0), disk, request, () => now)
    expect(await restarted.snapshot()).toMatchObject({ source: 'cache', catalog: { revision: 2 } })
    await restarted.refresh(false)
    expect(request).toHaveBeenCalledTimes(1)
    now += TTL
    expect(await restarted.refresh(false)).toMatchObject({ state: 'ready', checkedAt: now })
    expect(request.mock.calls[1][0]).toBe('"one"')
  }))
  it('rejects malformed, stale, and conflicting same-revision responses without replacing good bytes', () => fixture(async root => {
    let now = 1000
    const disk = new CatalogDisk(root)
    const request = vi.fn<CatalogTransport>().mockResolvedValueOnce(response(2))
      .mockResolvedValueOnce(response(1)).mockResolvedValueOnce({kind:'data',bytes:bytes('{'),etag:null})
      .mockResolvedValueOnce({kind:'data',bytes:bytes(JSON.stringify({schemaVersion:1,revision:2,entries:[{bad:true}]})),etag:null})
    const engine = new CatalogEngine(raw(0), disk, request, () => now)
    await engine.refresh(true)
    const before = await readFile(join(root, 'catalog-cache.json'))
    for (const error of ['stale','invalid','invalid']) {
      now += RETRY
      expect(await engine.refresh(true)).toMatchObject({error,catalog:{revision:2}})
      expect(await readFile(join(root,'catalog-cache.json'))).toEqual(before)
    }
  }))
  it('coalesces refresh and rate limits manual attempts', () => fixture(async root => {
    let resolve!: (v: ReturnType<typeof response>) => void
    const request = vi.fn<CatalogTransport>().mockImplementation(() => new Promise(r => { resolve = r }))
    const engine = new CatalogEngine(raw(0), new CatalogDisk(root), request, () => 1000)
    await engine.snapshot()
    const a = engine.refresh(true), b = engine.refresh(true)
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))
    resolve(response(1))
    expect(await a).toEqual(await b)
    await engine.refresh(true)
    expect(request).toHaveBeenCalledTimes(1)
  }))
  it('falls back from corrupt or older cache and rejects unsolicited 304', () => fixture(async root => {
    await writeFile(join(root,'catalog-cache.json'), 'bad')
    const request = vi.fn<CatalogTransport>().mockResolvedValue({kind:'unchanged'})
    const engine = new CatalogEngine(raw(2), new CatalogDisk(root), request, () => 1000)
    expect(await engine.snapshot()).toMatchObject({source:'bundled',catalog:{revision:2}})
    expect(await engine.refresh(true)).toMatchObject({error:'invalid',catalog:{revision:2}})
    const disk = new CatalogDisk(root)
    await disk.save({raw:raw(1),etag:'"old"',checkedAt:1000})
    expect(await new CatalogEngine(raw(2), disk, request, () => 1000).snapshot()).toMatchObject({source:'bundled',catalog:{revision:2}})
  }))
  it('retains the previous catalog if the atomic cache write fails', () => fixture(async root => {
    const disk = new CatalogDisk(root)
    vi.spyOn(disk,'save').mockRejectedValue(new Error('disk full'))
    const engine = new CatalogEngine(raw(0), disk, vi.fn<CatalogTransport>().mockResolvedValue(response(1)), () => 1000)
    expect(await engine.refresh(true)).toMatchObject({error:'storage',catalog:{revision:0}})
  }))
})
describe('fixed transport', () => {
  it('requests only the fixed endpoint without credentials and accepts bounded bytes', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(raw(1), {headers:{etag:'"tag"'}}))
    const result = await requestCatalog('"old"', fetcher)
    expect(result).toMatchObject({kind:'data',etag:'"tag"'})
    expect(fetcher.mock.calls[0][0]).toBe(CATALOG_REMOTE_URL)
    expect(fetcher.mock.calls[0][1]).toMatchObject({redirect:'error',credentials:'omit',headers:{'If-None-Match':'"old"'}})
  })
  it('rejects redirects, oversized streams, bad status and network errors', async () => {
    for (const res of [new Response(null,{status:302}),new Response(null,{status:500}),new Response(new Uint8Array(1024*1024+1)),new Response('x',{headers:{'content-length':'9999999'}})]) {
      await expect(requestCatalog(null, vi.fn<typeof fetch>().mockResolvedValue(res))).rejects.toThrow()
    }
    await expect(requestCatalog(null, vi.fn<typeof fetch>().mockRejectedValue(new DOMException('timeout','TimeoutError')))).rejects.toThrow()
  })
  it('handles conditional 304 and rejects arbitrary asset paths before fetch', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null,{status:304}))
    expect(await requestCatalog('"old"',fetcher)).toEqual({kind:'unchanged'})
    await expect(requestAsset('../evil.png',fetcher)).rejects.toThrow()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})
describe('image validation and bounded cache', () => {
  it('validates actual raster signature, dimensions, digest and extension', () => {
    expect(rasterInfo(png)).toEqual({mime:'image/png',width:1,height:1})
    expect(verifyRaster(png,'catalog/assets/x.png',digest(png))).toBe('image/png')
    expect(verifyRaster(png,'catalog/assets/x.jpg',digest(png))).toBeNull()
    expect(verifyRaster(png,'catalog/assets/x.png','a'.repeat(64))).toBeNull()
    expect(verifyRaster(Buffer.from('<svg/>'),'catalog/assets/x.png',digest(Buffer.from('<svg/>')))).toBeNull()
    const large = Buffer.from(png); large.writeUInt32BE(100000,16)
    expect(verifyRaster(large,'catalog/assets/x.png',digest(large))).toBeNull()
  })
  it('stores images in fixed slots and checks integrity after corruption', () => fixture(async root => {
    const disk = new CatalogDisk(root)
    const hash = digest(png)
    await disk.saveImage(hash,png)
    expect(await disk.readImage(hash)).toEqual(png)
    await writeFile(join(root,'image-'+hash[0]+'.bin'),'corrupt')
    expect(await disk.readImage(hash)).toBeNull()
  }))
})

describe('lazy catalog images', () => {
  const game = {id:'fixture',name:'Fixture',description:{en:'Fixture'},canonicalUrl:'https://example.com/play',categories:['idle'],tags:[],enabled:true,reviewedAt:'2026-12-03',sources:['https://example.com'],image:{kind:'asset',path:'catalog/assets/fixture.png',sha256:digest(png)}}
  const bundle = JSON.stringify({schemaVersion:1,revision:1,entries:[game]})
  it('loads only approved IDs, deduplicates requests, caches verified data and falls back offline', () => fixture(async root => {
    const disk = new CatalogDisk(root)
    const engine = new CatalogEngine(bundle,disk,vi.fn<CatalogTransport>(),()=>1000,false)
    const request = vi.fn<(path:string)=>Promise<Buffer>>().mockResolvedValue(png)
    const images = new CatalogImages(engine,disk,root,request,()=>1000,true)
    expect(await images.get('unknown')).toBeNull()
    expect(request).not.toHaveBeenCalled()
    const results = await Promise.all([images.get('fixture'),images.get('fixture')])
    expect(results).toEqual([ 'data:image/png;base64,'+png.toString('base64'), 'data:image/png;base64,'+png.toString('base64') ])
    expect(request).toHaveBeenCalledTimes(1)
    const offline = new CatalogImages(engine,disk,root,request,()=>1000,false)
    expect(await offline.get('fixture')).toBe(results[0])
    expect(request).toHaveBeenCalledTimes(1)
  }))
  it('rejects invalid images and rate limits failed requests', () => fixture(async root => {
    const disk = new CatalogDisk(root)
    const engine = new CatalogEngine(bundle,disk,vi.fn<CatalogTransport>(),()=>1000,false)
    const request = vi.fn<(path:string)=>Promise<Buffer>>().mockResolvedValue(Buffer.from('<svg/>'))
    const images = new CatalogImages(engine,disk,root,request,()=>1000,true)
    expect(await images.get('fixture')).toBeNull()
    expect(await images.get('fixture')).toBeNull()
    expect(request).toHaveBeenCalledTimes(1)
  }))
  it('uses valid bundled bytes without network and disables refresh in verification mode', () => fixture(async root => {
    const disk = new CatalogDisk(root)
    const transport = vi.fn<CatalogTransport>()
    const engine = new CatalogEngine(bundle,disk,transport,()=>1000,false)
    const request = vi.fn<(path:string)=>Promise<Buffer>>()
    await mkdir(join(root,'catalog','assets'),{recursive:true})
    await writeFile(join(root,'catalog','assets','fixture.png'),png)
    const images = new CatalogImages(engine,disk,root,request,()=>1000,false)
    expect(await images.get('fixture')).toMatch(/^data:image\/png;base64,/)
    expect(await engine.refresh(true)).toMatchObject({error:'offline',catalog:{revision:1}})
    expect(transport).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
  }))
})

describe('raster hardening', () => {
  it('rejects truncated PNG and animated PNG metadata', () => {
    expect(rasterInfo(png.subarray(0,33))).toBeNull()
    const animated=Buffer.from(png); animated.write('acTL',37,'ascii')
    expect(rasterInfo(animated)).toBeNull()
  })
  it('checks simple and extended WebP dimensions against actual frame', () => {
    const simple=Buffer.from('UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoCAAMAAUAmJaACdLoB+AADsAD+8ut//NgVzXPv9//S4P0uD9Lg/9KQAAA=','base64')
    const alpha=Buffer.from('UklGRl4AAABXRUJQVlA4WAoAAAAQAAAAAQAAAgAAQUxQSAcAAAAAZGRkZGRkAFZQOCAwAAAA0AEAnQEqAgADAAFAJiWgAnS6AfgAA7AA/vLrf/zYFc1z7/f/0uD9Lg/S4P/SkAAA','base64')
    expect(rasterInfo(simple)).toEqual({mime:'image/webp',width:2,height:3})
    expect(rasterInfo(alpha)).toEqual({mime:'image/webp',width:2,height:3})
    const conflict=Buffer.from(alpha); conflict[24]=0
    expect(rasterInfo(conflict)).toBeNull()
    const animated=Buffer.from(alpha); animated[20]|=2
    expect(rasterInfo(animated)).toBeNull()
  })
  it('rejects asset path suffix injection', async () => {
    const fetcher=vi.fn<typeof fetch>()
    await expect(requestAsset('catalog/assets/x.png\n',fetcher)).rejects.toThrow()
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('cache and concurrency boundaries', () => {
  const entry = (id:string, imageHash=digest(png)) => ({id,name:id,description:{en:id},canonicalUrl:'https://example.com/'+id,categories:['idle'],tags:[],enabled:true,reviewedAt:'2026-12-03',sources:['https://example.com'],image:{kind:'asset',path:'catalog/assets/'+id+'.png',sha256:imageHash}})
  const catalog = (revision:number, ids:string[]) => JSON.stringify({schemaVersion:1,revision,entries:ids.map(id=>entry(id))})
  it('rejects a valid conflicting same-revision catalog and never merges withdrawn entries', () => fixture(async root => {
    let now=1000
    const request=vi.fn<CatalogTransport>().mockResolvedValueOnce({kind:'data',bytes:bytes(catalog(2,['b'])),etag:'"b"'})
      .mockResolvedValueOnce({kind:'data',bytes:bytes(catalog(2,['c'])),etag:'"c"'})
    const engine=new CatalogEngine(catalog(1,['a']),new CatalogDisk(root),request,()=>now)
    expect((await engine.refresh(true)).catalog.entries.map(e=>e.id)).toEqual(['b'])
    now+=RETRY
    const result=await engine.refresh(true)
    expect(result.error).toBe('invalid')
    expect(result.catalog.entries.map(e=>e.id)).toEqual(['b'])
  }))
  it('rejects cache corruption even if changed JSON still parses, and never returns mutable engine state', () => fixture(async root => {
    const disk=new CatalogDisk(root)
    await disk.save({raw:raw(2),etag:'"old"',checkedAt:1000})
    const file=join(root,'catalog-cache.json')
    const cached=JSON.parse(await readFile(file,'utf8'))
    cached.raw=bytes(raw(3)).toString('base64')
    await writeFile(file,JSON.stringify(cached))
    const engine=new CatalogEngine(raw(1),disk,vi.fn<CatalogTransport>(),()=>1000)
    const snap=await engine.snapshot()
    expect(snap.catalog.revision).toBe(1)
    snap.catalog.revision=99
    expect((await engine.snapshot()).catalog.revision).toBe(1)
  }))
  it('queues a fifth approved image instead of losing it under concurrent renderer and IPC requests', () => fixture(async root => {
    const disk=new CatalogDisk(root)
    const engine=new CatalogEngine(catalog(1,['a','b','c','d','e']),disk,vi.fn<CatalogTransport>(),()=>1000)
    const resolvers:Array<(b:Buffer)=>void>=[]
    const request=vi.fn<(path:string)=>Promise<Buffer>>().mockImplementation(()=>new Promise(r=>resolvers.push(r)))
    const images=new CatalogImages(engine,disk,root,request,()=>1000)
    const pending=['a','b','c','d'].map(id=>images.get(id))
    await vi.waitFor(()=>expect(request).toHaveBeenCalledTimes(4))
    const fifth=images.get('e')
    expect(await Promise.race([fifth,new Promise(resolve=>setTimeout(()=>resolve('queued'),40))])).toBe('queued')
    expect(request).toHaveBeenCalledTimes(4)
    resolvers.forEach(resolve=>resolve(png))
    expect((await Promise.all([...pending,fifth])).every(value=>value?.startsWith('data:image/png;base64,'))).toBe(true)
    expect(request).toHaveBeenCalledTimes(4)
  }))
  it('bounds parallel image work and drops a result after its entry is withdrawn', () => fixture(async root => {
    const disk=new CatalogDisk(root)
    const requestCatalog=vi.fn<CatalogTransport>().mockResolvedValue(response(2))
    const engine=new CatalogEngine(catalog(1,['a','b','c','d','e']),disk,requestCatalog,()=>1000)
    const resolvers:Array<(b:Buffer)=>void>=[]
    const request=vi.fn<(path:string)=>Promise<Buffer>>().mockImplementation(()=>new Promise(r=>resolvers.push(r)))
    const images=new CatalogImages(engine,disk,root,request,()=>1000)
    const pending=['a','b','c','d'].map(id=>images.get(id))
    await vi.waitFor(()=>expect(request).toHaveBeenCalledTimes(4))
    const fifth=images.get('e')
    expect(await Promise.race([fifth,new Promise(resolve=>setTimeout(()=>resolve('queued'),40))])).toBe('queued')
    await engine.refresh(true)
    resolvers.forEach(r=>r(png))
    expect(await Promise.all([...pending,fifth])).toEqual([null,null,null,null,null])
    expect(request).toHaveBeenCalledTimes(4)
  }))
})
