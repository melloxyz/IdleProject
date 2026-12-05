import {describe,expect,it} from 'vitest'
import {parseMarketplaceCatalog} from './catalog'
import {marketplaceRows,validateMarketplaceCommand} from './view'
const now=1800000000
const release=(version:string,n:number,engine='>=0.4.0 <1.0.0')=>({manifest:{schemaVersion:1,id:'example.panel',version,engine,name:{en:'Reader',pt:'Leitor'},description:{en:'Read-only dashboard'},scope:{kind:'game',origins:['https://example.test']},permissions:['panel.render'],files:[]},sha256:n.toString(16).padStart(64,'0'),size:10,sourceCommit:'a'.repeat(40),releaseId:n,assetId:n})
const catalog=parseMarketplaceCatalog(Buffer.from(JSON.stringify({schemaVersion:1,revision:1,issuedAt:now,expiresAt:now+1000,entries:[{publisher:{namespace:'example',githubId:123,githubLogin:'example'},category:'dashboards',releases:[release('1.0.0',1),release('2.0.0',2),release('3.0.0',3,'>=1.0.0 <2.0.0')]}],revocations:[]})))
const opts={locale:'pt' as const,host:'0.4.20',query:'',category:'',gameOrigin:'',revokedDigests:[],installed:[],fresh:true}
describe('marketplace browsing projection',()=>{
  it('selects compatible stable release, filters localized text, category and exact game origin',()=>{
    expect(marketplaceRows(catalog,{...opts,query:'leitor',gameOrigin:'https://example.test'})[0].release.manifest.version).toBe('2.0.0')
    for(const patch of [{query:'missing'},{category:'utilities'},{gameOrigin:'https://example.test.evil.test'}])expect(marketplaceRows(catalog,{...opts,...patch})).toEqual([])
  })
  it('never offers revoked or stale updates and identifies installed version without treating local provenance as verified',()=>{
    const installed=[{id:'example.panel',version:'1.0.0',digest:release('1.0.0',1).sha256}]
    expect(marketplaceRows(catalog,{...opts,installed})[0].update?.manifest.version).toBe('2.0.0')
    expect(marketplaceRows(catalog,{...opts,installed,fresh:false})[0].update).toBeNull()
    expect(marketplaceRows(catalog,{...opts,installed,revokedDigests:[release('2.0.0',2).sha256]})[0].update).toBeNull()
    expect(marketplaceRows(catalog,{...opts,installed:[{...installed[0],digest:'f'.repeat(64)}]})[0].update).toBeNull()
  })
  it('only accepts bounded explicit read commands, never a URL, path or installation request',()=>{
    for(const x of [{kind:'inspect'},{kind:'refresh'},{kind:'stale'},{kind:'refresh',url:'https://evil.test'},{kind:'install'},{kind:'inspect',extra:true},null])expect(validateMarketplaceCommand(x)).toBe(!!x&&Object.keys(x).length===1&&['inspect','refresh','stale'].includes(x.kind))
  })
})
