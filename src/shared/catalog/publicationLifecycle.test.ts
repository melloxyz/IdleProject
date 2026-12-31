import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CatalogEngine, RETRY, TTL } from '../../main/catalog/engine'
import { CatalogDisk, hashBytes } from '../../main/catalog/disk'
import { CatalogImages } from '../../main/catalog/images'
import { requestCatalog, requestAsset } from '../../main/catalog/transport'
import { CATALOG_REMOTE_URL, type CatalogEntry, type GameCatalog } from './types'
import { assertCatalogRevision, validateCatalogPublication } from './publication'
import { catalogSections } from './hubView'
import { coverTheme } from './coverTheme'
import { planCatalogLaunch } from './launch'
import { emptySnapshot, applyAction } from '../workspace'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwSGgAAAIEASHL15SiAAAAAElFTkSuQmCC','base64')
const initial:CatalogEntry={id:'fixture-original',name:'Original',description:{en:'Original fixture'},canonicalUrl:'https://example.com/original',categories:['idle'],tags:[],enabled:true,reviewedAt:'2026-12-03',sources:['https://example.com/']}
const nextEntry:CatalogEntry={...initial,id:'fixture-new',name:'New fixture',description:{en:'New strategy fixture',pt:'Novo jogo de estrategia'},canonicalUrl:'https://example.com/new',categories:['strategy'],tags:['idle'],featuredOrder:1}
const withCover:CatalogEntry={...initial,id:'fixture-covered',name:'Covered fixture',canonicalUrl:'https://example.com/covered',image:{kind:'asset',path:'catalog/assets/fixture-covered.png',sha256:hashBytes(png)},referral:{url:'https://example.com/covered?ref=fixture',disclosure:{en:'Synthetic referral'}}}
const bundle:GameCatalog={schemaVersion:1,revision:4,entries:[initial]}
const update:GameCatalog={schemaVersion:1,revision:5,entries:[initial,nextEntry,withCover]}
const assetUrl=CATALOG_REMOTE_URL.replace('catalog/games.json','catalog/assets/fixture-covered.png')
describe('maintainer catalog-only publication lifecycle',()=>{
  it('uses a newer bundle instead of replaying removed listings from cache or an older remote catalog',async()=>{
    const root=await mkdtemp(join(tmpdir(),'idle-catalog-stale-cache-'))
    try {
      const disk=new CatalogDisk(root)
      await disk.save({raw:JSON.stringify(bundle),etag:'"old"',checkedAt:1000})
      const replacement={...update,entries:[nextEntry]}
      const request=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(bundle)))
      const engine=new CatalogEngine(JSON.stringify(replacement),disk,etag=>requestCatalog(etag,request),()=>2000)
      expect(await engine.snapshot()).toMatchObject({source:'bundled',catalog:replacement})
      expect(await engine.refresh(true)).toMatchObject({error:'stale',catalog:replacement})
    } finally {await rm(root,{recursive:true,force:true})}
  })
  it('discovers added games on the same client, fetches authorized cover, persists offline and rolls back at higher revision without touching workspace',async()=>{
    const root=await mkdtemp(join(tmpdir(),'idle-gh6-publication-'))
    try {
      const disk=new CatalogDisk(join(root,'cache'))
      await mkdir(join(root,'app'),{recursive:true})
      let published=update, now=1000, offline=false
      const fetcher=vi.fn<typeof fetch>().mockImplementation(async input=>{
        if(offline) throw Error('offline')
        if(input===CATALOG_REMOTE_URL) return new Response(JSON.stringify(published),{headers:{etag:'"rev-'+published.revision+'"'}})
        if(input===assetUrl) return new Response(new Uint8Array(png))
        throw Error('Unexpected network destination')
      })
      const request=(etag:string|null)=>requestCatalog(etag,fetcher)
      const asset=(path:string)=>requestAsset(path,fetcher)
      const engine=new CatalogEngine(JSON.stringify(bundle),disk,request,()=>now)
      const images=new CatalogImages(engine,disk,join(root,'app'),asset,()=>now)
      const existing=applyAction(emptySnapshot(),{type:'tab/create',id:'existing',name:'Original',baseUrl:initial.canonicalUrl})
      const frozen=JSON.stringify(existing)
      expect((await engine.snapshot()).catalog.entries).toHaveLength(1)
      assertCatalogRevision(bundle,update)
      validateCatalogPublication(update,()=>png)
      const refreshed=await engine.refresh(true)
      expect(refreshed).toMatchObject({source:'remote',catalog:{revision:5}})
      expect(catalogSections(refreshed.catalog,'pt','','').all.map(e=>e.id)).toEqual(expect.arrayContaining(['fixture-new','fixture-covered']))
      expect(catalogSections(refreshed.catalog,'pt','','').featured.map(e=>e.id)).toEqual(['fixture-new'])
      expect(coverTheme(nextEntry)).toBe('strategy')
      expect(await images.get(nextEntry.id)).toBeNull()
      expect(fetcher).toHaveBeenCalledTimes(1)
      expect(await images.get(withCover.id)).toBe('data:image/png;base64,'+png.toString('base64'))
      expect(fetcher.mock.calls[1][0]).toBe(assetUrl)
      expect(fetcher.mock.calls[1][1]).toMatchObject({credentials:'omit',redirect:'error'})
      const plan=planCatalogLaunch(existing,refreshed.catalog,{id:withCover.id,revision:5,name:'Demo',referral:true},{tabId:'new-tab',accountId:'new-account'})
      expect(plan?.initialUrl).toBe(withCover.referral!.url)
      expect(JSON.stringify(existing)).toBe(frozen)
      const newState=plan!.actions.reduce(applyAction,existing)
      expect(newState.accounts['new-account'].homeUrl).toBe(withCover.canonicalUrl)
      offline=true
      const restarted=new CatalogEngine(JSON.stringify(bundle),disk,request,()=>now)
      expect(await restarted.snapshot()).toMatchObject({source:'cache',catalog:{revision:5}})
      expect(await new CatalogImages(restarted,disk,join(root,'app'),asset,()=>now,false).get(withCover.id)).toMatch(/^data:image\/png;base64,/)
      now+=TTL
      expect(await restarted.refresh(false)).toMatchObject({error:'network',catalog:{revision:5}})
      offline=false;now+=RETRY
      published={...bundle,revision:6}
      assertCatalogRevision(update,published)
      expect(await restarted.refresh(true)).toMatchObject({catalog:{revision:6}})
      expect((await restarted.snapshot()).catalog.entries.map(e=>e.id)).toEqual([initial.id])
      expect(await new CatalogImages(restarted,disk,join(root,'app'),asset,()=>now).get(withCover.id)).toBeNull()
      expect(newState.accounts['new-account'].homeUrl).toBe(withCover.canonicalUrl)
    } finally {await rm(root,{recursive:true,force:true})}
  })
})
