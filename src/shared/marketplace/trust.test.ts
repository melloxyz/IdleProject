import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { authenticateMarketplaceBundle, marketplaceTrustLimits } from '../../main/marketplace/trust'

const root=generateKeyPairSync('ed25519'), publisher=generateKeyPairSync('ed25519'), rotated=generateKeyPairSync('ed25519')
const now=1_800_000_000
const domain='IdleProject-Marketplace/v1/'
const publicDer=(key:typeof root.publicKey)=>key.export({type:'spki',format:'der'}).toString('base64')
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value))
const signed=(role:string, bytes:Buffer,key:typeof root.privateKey)=>sign(null,Buffer.concat([Buffer.from(domain+role+'\0'),bytes]),key).toString('base64')
function delegation(patch:Record<string,unknown>={}){return {schemaVersion:1,epoch:1,issuedAt:now-60,expiresAt:now+86400*30,firstRevision:1,lastRevision:1000,publicKey:publicDer(publisher.publicKey),...patch}}
function catalog(patch:Record<string,unknown>={}){return {schemaVersion:1,revision:1,issuedAt:now,expiresAt:now+86400,entries:[],revocations:[],...patch}}
function bundle(d=delegation(), c=catalog(), key=publisher.privateKey, rootKey=root.privateKey){
  const db=encode(d), cb=encode(c)
  return {schemaVersion:1,delegation:db.toString('base64'),delegationSignature:signed('delegation',db,rootKey),catalog:cb.toString('base64'),catalogSignature:signed('catalog',cb,key)}
}
const verify=(b:unknown,time=now)=>authenticateMarketplaceBundle(encode(b),root.publicKey,time)
describe('marketplace signed trust',()=>{
  it('authenticates exact catalog bytes and separates root and publication roles',()=>{
    const b=bundle(), a=verify(b)
    expect(a.catalog.revision).toBe(1)
    expect(a.catalogDigest).toBe(createHash('sha256').update(Buffer.from(b.catalog,'base64')).digest('hex'))
    expect(a.delegation.epoch).toBe(1)
    expect(()=>verify(bundle(delegation({publicKey:publicDer(root.publicKey)}),catalog(),root.privateKey))).toThrow()
    expect(()=>verify(bundle(delegation(),catalog(),root.privateKey))).toThrow()
    expect(()=>verify(bundle(delegation(),catalog(),publisher.privateKey,rotated.privateKey))).toThrow()
  })
  it('rejects tampering, untrusted signer, noncanonical encodings and duplicate fields',()=>{
    const b=bundle()
    expect(()=>verify({...b,catalog:encode(catalog({revision:2})).toString('base64')})).toThrow()
    expect(()=>verify({...b,catalogSignature:b.catalogSignature+'\n'})).toThrow()
    expect(()=>verify({...b,extra:true})).toThrow()
    expect(()=>authenticateMarketplaceBundle(Buffer.from(JSON.stringify(b).replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1')),root.publicKey,now)).toThrow()
    expect(()=>authenticateMarketplaceBundle(Buffer.alloc(marketplaceTrustLimits.bundleBytes+1),root.publicKey,now)).toThrow()
    expect(()=>authenticateMarketplaceBundle(encode(b),null,now)).toThrow()
  })
  it('requires a bounded root-authorized revision range and matching validity windows',()=>{
    for(const d of [delegation({lastRevision:10001}),delegation({firstRevision:2}),delegation({expiresAt:now+60}),delegation({issuedAt:now+1}),delegation({publicKey:publicDer(rotated.publicKey)})]){
      expect(()=>verify(bundle(d))).toThrow()
    }
    expect(()=>verify(bundle(delegation(),catalog({expiresAt:now})),now)).toThrow()
    expect(()=>verify(bundle(),now+86400)).toThrow()
    expect(()=>verify(bundle(),now-301)).toThrow()
  })
  it('accepts a newly authorized rotated key and never an old signer for the new delegation',()=>{
    const d=delegation({epoch:2,firstRevision:1001,lastRevision:2000,publicKey:publicDer(rotated.publicKey)})
    expect(verify(bundle(d,catalog({revision:1001}),rotated.privateKey)).delegation.epoch).toBe(2)
    expect(()=>verify(bundle(d,catalog({revision:1001})))).toThrow()
  })
})

import { advanceMarketplaceHistory, emptyMarketplaceHistory } from '../../main/marketplace/history'
import { requestMarketplaceBundle, MARKETPLACE_BUNDLE_URL } from '../../main/marketplace/transport'
const hash=(n:number)=>n.toString(16).padStart(64,'0')
const release=(n=1)=>({manifest:{schemaVersion:1,id:'example.panel',version:'1.0.0',engine:'>=0.4.0 <1.0.0',name:{en:'Example'},description:{en:'A panel'},scope:{kind:'universal'},permissions:['panel.render'],files:[]},sha256:hash(n),size:200,sourceCommit:'a'.repeat(40),releaseId:n,assetId:n})
const entry=(r=release(),id=123)=>({publisher:{namespace:'example',githubId:id,githubLogin:'example'},category:'dashboards',releases:[r]})
const revoked={id:'example.panel',version:'1.0.0',sha256:hash(1),reason:'security'}
const snapshot=(patch:Record<string,unknown>={},d=delegation(),key=publisher.privateKey)=>verify(bundle(d,catalog(patch),key))
describe('marketplace durable continuity',()=>{
  it('rejects rollback, equivocation, reuse of versions, digest or publisher identity after omission',()=>{
    let h=advanceMarketplaceHistory(emptyMarketplaceHistory(),snapshot({entries:[entry()]}))
    h=advanceMarketplaceHistory(h,snapshot({revision:2}))
    for(const c of [snapshot(),snapshot({revision:2,entries:[entry()]}),snapshot({revision:3,entries:[entry(release(2))]}),snapshot({revision:3,entries:[entry(release(),124)]}),snapshot({revision:3,entries:[entry({...release(),size:201})]})]){
      expect(()=>advanceMarketplaceHistory(h,c)).toThrow()
    }
    expect(advanceMarketplaceHistory(h,snapshot({revision:3,entries:[entry()]})).releases).toHaveLength(1)
  })
  it('keeps revocations even when later catalogs omit them and prevents digest replacement',()=>{
    let h=advanceMarketplaceHistory(emptyMarketplaceHistory(),snapshot({entries:[entry()],revocations:[revoked]}))
    h=advanceMarketplaceHistory(h,snapshot({revision:2}))
    expect(h.revocations).toEqual([revoked])
    expect(()=>advanceMarketplaceHistory(h,snapshot({revision:3,revocations:[{...revoked,sha256:hash(2)}]}))).toThrow()
    expect(()=>advanceMarketplaceHistory(h,snapshot({revision:3,entries:[entry(release(2))]}))).toThrow()
  })
  it('rejects delegation equivocation and rollback, allows only disjoint rotated revision ranges',()=>{
    const h=advanceMarketplaceHistory(emptyMarketplaceHistory(),snapshot())
    expect(()=>advanceMarketplaceHistory(h,snapshot({revision:2},delegation({expiresAt:now+86400*29})))).toThrow()
    const overlap=delegation({epoch:2,firstRevision:2,lastRevision:2000,publicKey:publicDer(rotated.publicKey)})
    expect(()=>advanceMarketplaceHistory(h,snapshot({revision:2},overlap,rotated.privateKey))).toThrow()
    const d=delegation({epoch:2,firstRevision:1001,lastRevision:2000,publicKey:publicDer(rotated.publicKey)})
    const next=advanceMarketplaceHistory(h,snapshot({revision:1001},d,rotated.privateKey))
    expect(next.delegation?.epoch).toBe(2)
    expect(()=>advanceMarketplaceHistory(next,snapshot({revision:2}))).toThrow()
  })
})
describe('marketplace restricted transport',()=>{
  it('requests only the fixed HTTPS source without credentials or redirects',async()=>{
    const bytes=encode(bundle())
    const fetcher:typeof fetch=async(url,options)=>{
      expect(url).toBe(MARKETPLACE_BUNDLE_URL)
      expect(options?.redirect).toBe('error');expect(options?.credentials).toBe('omit')
      expect(options?.referrerPolicy).toBe('no-referrer');expect(options?.signal).toBeDefined()
      return new Response(bytes)
    }
    expect(await requestMarketplaceBundle(fetcher)).toEqual(bytes)
  })
  it('rejects bad responses and oversized streaming bodies',async()=>{
    await expect(requestMarketplaceBundle(async()=>new Response('bad',{status:503}))).rejects.toThrow()
    await expect(requestMarketplaceBundle(async()=>new Response('x',{headers:{'content-length':String(marketplaceTrustLimits.bundleBytes+1)}}))).rejects.toThrow()
    await expect(requestMarketplaceBundle(async()=>new Response(new Uint8Array(marketplaceTrustLimits.bundleBytes+1)))).rejects.toThrow()
  })
})

import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { MarketplaceCatalogService } from '../../main/marketplace/service'
async function temporary(run:(dir:string)=>Promise<void>){
  const dir=await mkdtemp(join(tmpdir(),'idle-marketplace-test-'))
  try{await run(dir)}finally{await rm(dir,{recursive:true,force:true})}
}
describe('marketplace atomic cache and offline policy',()=>{
  it('fails closed without a root and does not contact the network',async()=>temporary(async dir=>{
    let calls=0
    const service=new MarketplaceCatalogService(dir,null,()=>now,async()=>{calls++;throw Error('network')})
    expect((await service.refresh()).status).toBe('unconfigured')
    expect(calls).toBe(0)
  }))
  it('persists authenticated high-water state, revocations and offline expiry across restarts',async()=>temporary(async dir=>{
    let time=now, calls=0, offline=false
    let wire=encode(bundle(delegation(),catalog({entries:[entry()],revocations:[revoked]})))
    const fetcher:typeof fetch=async()=>{calls++;if(offline)throw Error('offline');return new Response(wire)}
    let service=new MarketplaceCatalogService(dir,root.publicKey,()=>time,fetcher)
    expect((await service.refresh()).status).toBe('fresh')
    expect((await service.refresh()).status).toBe('fresh');expect(calls).toBe(1)
    time+=21601
    wire=encode(bundle(delegation(),catalog({revision:2})))
    expect((await service.refresh()).revokedDigests).toEqual([hash(1)])
    offline=true
    service=new MarketplaceCatalogService(dir,root.publicKey,()=>time,fetcher)
    expect((await service.refresh(true)).status).toBe('offline-fresh')
    expect((await service.inspect()).catalog?.revision).toBe(2)
    time=now+86400
    expect((await service.inspect()).status).toBe('expired')
    expect((await service.inspect()).revokedDigests).toEqual([hash(1)])
    time=now+21601
    service=new MarketplaceCatalogService(dir,root.publicKey,()=>time,fetcher)
    expect((await service.inspect()).status).toBe('clock-rollback')
  }))
  it('rejects rollback and invalid signatures without replacing the accepted catalog',async()=>temporary(async dir=>{
    let wire=encode(bundle(delegation(),catalog({revision:2})))
    const fetcher:typeof fetch=async()=>new Response(wire)
    const service=new MarketplaceCatalogService(dir,root.publicKey,()=>now,fetcher)
    expect((await service.refresh()).catalog?.revision).toBe(2)
    wire=encode(bundle())
    expect((await service.refresh(true)).status).toBe('rejected')
    expect((await service.inspect()).catalog?.revision).toBe(2)
    wire=encode({...bundle(delegation(),catalog({revision:3})),catalogSignature:bundle().catalogSignature})
    expect((await service.refresh(true)).status).toBe('rejected')
    expect((await service.inspect()).catalog?.revision).toBe(2)
  }))
  it('does not silently fall back to an older slot after active cache damage',async()=>temporary(async dir=>{
    let rev=1
    const fetcher:typeof fetch=async()=>new Response(encode(bundle(delegation(),catalog({revision:rev}))))
    let service=new MarketplaceCatalogService(dir,root.publicKey,()=>now,fetcher)
    await service.refresh();rev=2;await service.refresh(true)
    const marker=JSON.parse(await readFile(join(dir,'marketplace-pointer.json'),'utf8'))
    await writeFile(join(dir,'marketplace-slot-'+marker.slot+'.json'),'corrupt')
    service=new MarketplaceCatalogService(dir,root.publicKey,()=>now,fetcher)
    const result=await service.refresh(true)
    expect(result.status).toBe('storage-error')
    expect(result.catalog).toBeNull()
  }))
  it('coalesces concurrent refreshes',async()=>temporary(async dir=>{
    let calls=0
    const service=new MarketplaceCatalogService(dir,root.publicKey,()=>now,async()=>{calls++;return new Response(encode(bundle()))})
    const result=await Promise.all([service.refresh(true),service.refresh(true),service.refresh(true)])
    expect(calls).toBe(1)
    expect(result.every(x=>x.status==='fresh')).toBe(true)
  }))
})

import { createMarketplaceCatalogService } from '../../main/marketplace/service'
describe('marketplace fail-closed recovery',()=>{
  it('keeps production service configured without treating missing metadata as trusted',async()=>temporary(async dir=>{
    const service=createMarketplaceCatalogService(dir)
    expect(service.configured).toBe(true)
    expect((await service.inspect()).status).toBe('unavailable')
  }))
  it('refuses a missing pointer with an orphaned slot instead of resetting history',async()=>temporary(async dir=>{
    const fetcher:typeof fetch=async()=>new Response(encode(bundle()))
    let service=new MarketplaceCatalogService(dir,root.publicKey,()=>now,fetcher)
    await service.refresh()
    await rm(join(dir,'marketplace-pointer.json'))
    service=new MarketplaceCatalogService(dir,root.publicKey,()=>now,fetcher)
    expect((await service.refresh()).status).toBe('storage-error')
  }))
  it('does not accept a catalog when the wall clock regresses during the first request',async()=>temporary(async dir=>{
    let time=now
    const service=new MarketplaceCatalogService(dir,root.publicKey,()=>time,async()=>{
      time=now-1
      return new Response(encode(bundle()))
    })
    const result=await service.refresh()
    expect(result.status).toBe('clock-rollback')
    expect(result.catalog).toBeNull()
  }))
  it('rejects an expired first catalog and does not persist it as trusted',async()=>temporary(async dir=>{
    const service=new MarketplaceCatalogService(dir,root.publicKey,()=>now+86400,async()=>new Response(encode(bundle())))
    const result=await service.refresh()
    expect(result.status).toBe('rejected')
    expect(result.catalog).toBeNull()
  }))
})

const diskFault=vi.hoisted(()=>({path:null as string|null}))
vi.mock('@shared/workspaceStore',async importOriginal=>{
  const actual=await importOriginal<typeof import('@shared/workspaceStore')>()
  return {...actual,atomicWrite:async(...args:Parameters<typeof actual.atomicWrite>)=>{
    if(args[0]===diskFault.path)throw Error('synthetic pointer write failure')
    return actual.atomicWrite(...args)
  }}
})
describe('AS3 interrupted Marketplace trust commit',()=>{
  it('preserves the last committed catalog and known revocations after inactive-slot commit failure',async()=>temporary(async dir=>{
    let wire=encode(bundle(delegation(),catalog({entries:[entry()],revocations:[revoked]})))
    const fetcher:typeof fetch=async()=>new Response(wire)
    const service=new MarketplaceCatalogService(dir,root.publicKey,()=>now,fetcher)
    const first=await service.refresh()
    expect(first.status).toBe('fresh')
    const pointer=join(dir,'marketplace-pointer.json'), previous=await readFile(pointer)
    wire=encode(bundle(delegation(),catalog({revision:2})))
    diskFault.path=pointer
    try{
      const failed=await service.refresh(true)
      expect(failed.status).toBe('storage-error')
      expect(failed.catalog).toBeNull()
      expect(service.currentCatalogFresh(first.catalogDigest!)).toBe(false)
      expect(await readFile(pointer)).toEqual(previous)
      const marker=JSON.parse(previous.toString())
      const inactive=JSON.parse(await readFile(join(dir,'marketplace-slot-'+(marker.slot===0?1:0)+'.json'),'utf8'))
      expect(JSON.parse(Buffer.from(JSON.parse(Buffer.from(inactive.wire,'base64').toString()).catalog,'base64').toString()).revision).toBe(2)
    }finally{diskFault.path=null}
    const restarted=new MarketplaceCatalogService(dir,root.publicKey,()=>now,fetcher)
    const restored=await restarted.inspect()
    expect(restored.catalog?.revision).toBe(1)
    expect(restored.revokedDigests).toEqual([hash(1)])
    expect(restarted.packageAllowed({manifest:verify(bundle(delegation(),catalog({entries:[entry()]}))).catalog.entries[0].releases[0].manifest,digest:hash(1)},'local-unverified','runtime')).toBe(false)
    const retried=await restarted.refresh(true)
    expect(retried.catalog?.revision).toBe(2)
    expect(retried.revokedDigests).toEqual([hash(1)])
  }))
})
