import {createHash,generateKeyPairSync} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {describe,it,expect} from 'vitest'
import {createPinnedMarketplaceRoot,MARKETPLACE_ROOT_SHA256} from '../../main/marketplace/productionRoot'
import {authenticateMarketplaceBundle} from '../../main/marketplace/trust'
import {createMarketplaceCatalogService,MarketplaceCatalogService} from '../../main/marketplace/service'
const initial=readFileSync(join(process.cwd(),'src/shared/marketplace/fixtures/initial-catalog.json'))
const issued=1796482376
const expires=1797000776
describe('CM5 production marketplace root',()=>{
  it('pins the reviewed public key and authenticates the actual initial bundle at issuance',()=>{
    const root=createPinnedMarketplaceRoot()
    expect(root.asymmetricKeyType).toBe('ed25519')
    expect(createHash('sha256').update(root.export({format:'der',type:'spki'})).digest('hex')).toBe(MARKETPLACE_ROOT_SHA256)
    expect(MARKETPLACE_ROOT_SHA256).toBe('dc638fa1c6e12b9f0038e89cea189fb8b881d192520fad2a5a8c3cdc76af351b')
    expect(createHash('sha256').update(initial).digest('hex')).toBe('bde5dfaac41f01e32f5a8e9cc7fd6bf80a063c30530a265e56f90aeea54db941')
    const verified=authenticateMarketplaceBundle(initial,root,issued)
    expect(verified.catalogDigest).toBe('e7a4be298fb1fdc1fe5f2d0cce60d8c06cff687b8addd298fbddadfe55f2ca8d')
    expect(verified.catalog.entries.map(e=>e.releases[0].manifest.id).sort()).toEqual(['idleproject.hello-panel','idleproject.pokeidle'])
    expect(verified.catalog.revision).toBe(1)
    expect(verified.catalog.expiresAt).toBe(expires)
    expect(()=>authenticateMarketplaceBundle(initial,generateKeyPairSync('ed25519').publicKey,issued)).toThrow()
    expect(()=>authenticateMarketplaceBundle(initial,root,expires)).toThrow()
  })
  it('starts configured without contacting the network during inspection, and persists verified metadata in isolation',async()=>{
    const dir=await mkdtemp(join(tmpdir(),'idle-production-root-'))
    try{
      const service=createMarketplaceCatalogService(join(dir,'factory'))
      expect(service.configured).toBe(true)
      expect((await service.inspect()).status).toBe('unavailable')
      const live=new MarketplaceCatalogService(join(dir,'test'),createPinnedMarketplaceRoot(),()=>issued,async()=>new Response(initial))
      expect((await live.refresh()).status).toBe('fresh')
      const restarted=new MarketplaceCatalogService(join(dir,'test'),createPinnedMarketplaceRoot(),()=>issued,async()=>{throw Error('offline')})
      expect((await restarted.inspect()).catalog?.revision).toBe(1)
      expect((await restarted.refresh(true)).status).toBe('offline-fresh')
    }finally{await rm(dir,{recursive:true,force:true})}
  })
})
