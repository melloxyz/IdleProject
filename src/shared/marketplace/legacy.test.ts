import {describe,it,expect} from 'vitest'
import {legacyCompanionMigration} from './legacy'
import {marketplaceRows} from './view'
import {selectInstallRelease} from '../../main/marketplace/install'
import {parseMarketplaceCatalog} from './catalog'
import type {MarketplaceView} from './view'
const id='idleproject.pokeidle',hash='36e98a8701c0a8763d841ba59283b6c6ecc59cbfb3f7fa75a24a0475407bd175'
const installed={id,version:'0.3.0',digest:hash,provenance:'local-unverified' as const}
const publisher={namespace:'idleproject',githubId:93786073,githubLogin:'melloxyz'}
const manifest={schemaVersion:1,id,version:'0.3.1',engine:'>=0.4.15 <1.0.0',name:{en:'Companion'},description:{en:'Reviewed migration'},scope:{kind:'game',origins:['https://pokeidle.io']},permissions:['panel.render','game.state.read'],files:[{path:'dashboard.json',size:100,sha256:'c'.repeat(64)}]}
const release={manifest,sha256:'d'.repeat(64),size:1000,sourceCommit:'a'.repeat(40),releaseId:1,assetId:1}
const catalog=parseMarketplaceCatalog(Buffer.from(JSON.stringify({schemaVersion:1,revision:1,issuedAt:1800000000,expiresAt:1800001000,entries:[{publisher,category:'game-specific',releases:[release]}],revocations:[]})))
const target=catalog.entries[0].releases[0]
const view:MarketplaceView={status:'fresh',catalog,catalogDigest:'b'.repeat(64),revokedDigests:[],checkedAt:1800000000,fresh:true}
const request={kind:'install' as const,id,sha256:target.sha256,catalogDigest:view.catalogDigest!,previousDigest:hash}
describe('CM5 reviewed local Companion migration',()=>{
  it('recognizes only exact legacy identity/version/digest and an official newer target',()=>{
    expect(legacyCompanionMigration(installed,publisher,target)).toBe(true)
    for(const patch of [{digest:'f'.repeat(64)},{id:'example.panel'},{version:'0.2.6'},{provenance:'marketplace-official' as const},{provenance:undefined}])expect(legacyCompanionMigration({...installed,...patch},publisher,target)).toBe(false)
    expect(legacyCompanionMigration(installed,{...publisher,githubId:123},target)).toBe(false)
    expect(legacyCompanionMigration(installed,publisher,{...target,manifest:{...target.manifest,version:'0.3.0'}})).toBe(false)
    expect(legacyCompanionMigration(installed,publisher,{...target,manifest:{...target.manifest,id:'idleproject.other'}})).toBe(false)
  })
  it('uses the same narrow migration decision in renderer projection and main selection',()=>{
    const opts={locale:'en' as const,host:'0.4.22',query:'',category:'',gameOrigin:'',revokedDigests:[],installed:[installed],fresh:true}
    expect(marketplaceRows(catalog,opts)[0].update?.sha256).toBe(target.sha256)
    expect(marketplaceRows(catalog,opts)[0].legacyMigration).toBe(true)
    expect(marketplaceRows(catalog,{...opts,fresh:false})[0].update).toBeNull()
    expect(marketplaceRows(catalog,{...opts,revokedDigests:[target.sha256]})[0].update).toBeNull()
    const local={manifest:{...target.manifest,version:installed.version},digest:hash,provenance:installed.provenance}
    expect(selectInstallRelease(view,request,'0.4.22',[local]).legacyMigration).toBe(true)
    expect(()=>selectInstallRelease(view,{...request,previousDigest:'f'.repeat(64)},'0.4.22',[local])).toThrow()
    expect(()=>selectInstallRelease(view,request,'0.4.22',[{...local,provenance:'marketplace-official'}])).toThrow()
    expect(()=>selectInstallRelease({...view,fresh:false},request,'0.4.22',[local])).toThrow()
    expect(()=>selectInstallRelease({...view,revokedDigests:[target.sha256]},request,'0.4.22',[local])).toThrow()
  })
})
