import {createHash,generateKeyPairSync,sign} from 'node:crypto'
import {mkdtemp,mkdir,rm,readFile,writeFile,rename,symlink,lstat} from 'node:fs/promises'
import {createServer,type Server} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterEach,describe,expect,it,vi} from 'vitest'
import {parseManifest,parseScope,type BrowserDescriptor,type BrowserDisclosure} from './contract'
import {browserExtensionIdFromKey,browserPolicyDigest} from '../../main/browserExtensions/packages'
import {acceptBrowserIndex,authenticateBrowserIndex,latestBrowserRelease,reviewedBrowserRelease,browserUpdateLimits,type ReviewedRelease} from '../../main/browserExtensions/updateTrust'
import {BrowserExtensionUpdates} from '../../main/browserExtensions/updates'
import {BrowserExtensionRegistry} from '../../main/browserExtensions/registry'
import {BrowserExtensionCoordinator} from '../../main/browserExtensions/coordinator'
import type {BrowserViewBinding,NativeExtensionInfo} from '../../main/browserExtensions/lifecycle'

const domain='IdleProject-BrowserExtensions/index/v1\0',base='https://fixture.example/extensions/',now=1_800_000_000
const signing=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519')
const key=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({type:'spki',format:'der'}).toString('base64')
const id=browserExtensionIdFromKey(key),game='https://game.example',scope=parseScope({origin:game,paths:['/*']})
const a='f00dccc1-5f75-42c3-a947-0123456789a1',b='f00dccc1-5f75-42c3-a947-0123456789a2'
const disclosure:BrowserDisclosure={status:'none-identified',transfers:[]}
function pkg(version:string,notice:BrowserDisclosure=disclosure,rollbackDigest:string|null=null){
  const manifest={manifest_version:3,name:'Synthetic',version,key,permissions:['storage'],content_scripts:[{matches:[game+'/*'],js:['fixture.js']}]}
  const bytes=Buffer.from(JSON.stringify({schemaVersion:1,files:Object.entries({'manifest.json':JSON.stringify(manifest),'fixture.js':'// version '+version}).map(([path,data])=>({path,data:Buffer.from(data).toString('base64')}))}))
  const input={id,gameId:'fixture',scope,engineMajor:45,disclosure:notice}
  const descriptor:BrowserDescriptor={...input,version,bytes:bytes.length,digest:createHash('sha256').update(bytes).digest('hex'),policyDigest:browserPolicyDigest(input,parseManifest(JSON.stringify(manifest),scope))}
  return {bytes,release:{descriptor,rollbackDigest}}
}
const v1=pkg('1.0'),v2=pkg('1.1',disclosure,v1.release.descriptor.digest)
const v3=pkg('1.2',{status:'identified',transfers:[{endpoint:'https://metrics.example/report',categories:['synthetic stats']}]})
const v4=pkg('1.3')
const d1=v1.release.descriptor,d2=v2.release.descriptor,d3=v3.release.descriptor
function wire(releases:ReviewedRelease[],revision=1,revokedDigests:string[]=[],patch:Record<string,unknown>={},privateKey=signing.privateKey,signatureDomain=domain){
  const payload=Buffer.from(JSON.stringify({schemaVersion:1,revision,issuedAt:now,expiresAt:now+86400*7,releases,revokedDigests,...patch}))
  return Buffer.from(JSON.stringify({schemaVersion:1,index:payload.toString('base64'),signature:sign(null,Buffer.concat([Buffer.from(signatureDomain),payload]),privateKey).toString('base64')}))
}
const authenticate=(bytes:Buffer)=>authenticateBrowserIndex(bytes,signing.publicKey)
const index1=wire([v1.release]),index2=wire([v1.release,v2.release],2),index3=wire([v1.release,v2.release,v3.release],3)
const roots:string[]=[]
afterEach(async()=>{for(const root of roots.splice(0))await rm(root,{recursive:true,force:true})})
async function fixture(){
  const root=await mkdtemp(join(tmpdir(),'be1-up-'));roots.push(root)
  let feed:Buffer=index1,clock=now,offline=false,bodyOverride:Buffer|null=null
  const fetcher=vi.fn<typeof fetch>(async (url,init)=>{
    expect(init?.credentials).toBe('omit');expect(init?.redirect).toBe('error');expect(init?.referrerPolicy).toBe('no-referrer')
    expect(init?.signal).toBeDefined()
    if(offline)throw Error('offline')
    if(url===base+'index.json')return new Response(Uint8Array.from(feed))
    const p=[v1,v2,v3,v4].find(p=>url===base+'packages/'+p.release.descriptor.digest+'.json')
    return p?new Response(Uint8Array.from(bodyOverride??p.bytes)):new Response(null,{status:404})
  })
  const options={source:{baseUrl:base,key:signing.publicKey},engineMajor:45,now:()=>clock,fetcher}
  const open=()=>BrowserExtensionUpdates.open(root,options)
  const service=await open()
  const registry=()=>BrowserExtensionRegistry.open(root,{isReviewed:d=>service.isReviewed(d),isLatest:d=>service.latest(d.id)?.digest===d.digest,getAccount:accountId=>[a,b].includes(accountId)?{account:{id:accountId,tabId:'fixture',homeUrl:game},tab:{id:'fixture',baseUrl:game}}:null})
  return {root,service,open,registry,options,fetcher,setFeed:(value:Buffer)=>{feed=value},advance:(seconds:number)=>{clock+=seconds},offline:()=>{offline=true},override:(value:Buffer)=>{bodyOverride=value}}
}

describe('BE1 signed update authority',()=>{
  it('binds exact reviewed data to a separate Ed25519 domain and key',()=>{
    const i=authenticate(index1)
    expect(acceptBrowserIndex(null,i,now)).toBe('new')
    expect(reviewedBrowserRelease(i,d1,45,now)?.descriptor.digest).toBe(d1.digest)
    expect(reviewedBrowserRelease(i,{...d1,gameId:'other'},45,now)).toBeNull()
    expect(reviewedBrowserRelease(i,d1,46,now)).toBeNull()
    expect(()=>authenticateBrowserIndex(index1,null)).toThrow()
    expect(()=>authenticate(wire([v1.release],1,[],{},other.privateKey))).toThrow()
    expect(()=>authenticate(wire([v1.release],1,[],{},signing.privateKey,'IdleProject-Marketplace/v1/catalog\0'))).toThrow()
    const raw=JSON.parse(index1.toString());raw.index=Buffer.from('{}').toString('base64')
    expect(()=>authenticate(Buffer.from(JSON.stringify(raw)))).toThrow()
  })
  it('rejects replay, equivocation, dropped history, backfill, same numeric version and revoked reauthorization',()=>{
    const i1=authenticate(index1),i2=authenticate(index2)
    expect(acceptBrowserIndex(i1,i2,now)).toBe('new')
    expect(acceptBrowserIndex(i2,i2,now)).toBe('same')
    expect(()=>acceptBrowserIndex(i2,i1,now)).toThrow()
    expect(()=>acceptBrowserIndex(i2,authenticate(wire([v1.release,v2.release],2,[],{expiresAt:now+3600})),now)).toThrow()
    expect(()=>acceptBrowserIndex(i2,authenticate(wire([v2.release],3)),now)).toThrow()
    expect(()=>authenticate(wire([v1.release,{...v2.release,rollbackDigest:null,descriptor:{...d2,version:'1.0.0'}}]))).toThrow()
    const rewritten={...v1.release,descriptor:{...d1,digest:'a'.repeat(64)}}
    expect(()=>acceptBrowserIndex(i2,authenticate(wire([rewritten,{...v2.release,rollbackDigest:null}],3)),now)).toThrow()
    const revoked=authenticate(wire([v1.release,v2.release],3,[d1.digest]))
    expect(()=>acceptBrowserIndex(revoked,authenticate(wire([v1.release,v2.release],4)),now)).toThrow()
    expect(reviewedBrowserRelease(revoked,d1,45,now)).toBeNull()
  })
  it('rejects expired/future indexes and does not downgrade from a revoked or incompatible latest version',()=>{
    expect(()=>acceptBrowserIndex(null,authenticate(wire([v1.release],1,[],{expiresAt:now})),now)).toThrow()
    expect(()=>acceptBrowserIndex(null,authenticate(wire([v1.release],1,[],{issuedAt:now+301})),now)).toThrow()
    expect(latestBrowserRelease(authenticate(wire([v1.release,v2.release],2,[d2.digest])),id,45,now)).toBeNull()
    expect(latestBrowserRelease(authenticate(wire([v1.release,{descriptor:{...d2,engineMajor:46},rollbackDigest:null}],2)),id,45,now)).toBeNull()
    expect(()=>authenticate(wire([v1.release,{...v3.release,rollbackDigest:d1.digest}]))).toThrow()
  })
})
describe('BE1 verified update staging and preferences',()=>{
  it('inert when unconfigured, rejects arbitrary origins and non-public key',async()=>{
    const f=await fixture()
    const absent=await BrowserExtensionUpdates.open(join(f.root,'absent'),{...f.options,source:null})
    expect(await absent.check()).toBe('unconfigured');expect(absent.latest(id)).toBeNull();expect(f.fetcher).not.toHaveBeenCalled()
    for(const url of ['http://fixture.example/extensions/','https://fixture.example/../updates/','https://user@fixture.example/extensions/','https://fixture.example/extensions/?token=a','https://127.0.0.1/extensions/']){
      await expect(BrowserExtensionUpdates.open(f.root,{...f.options,source:{baseUrl:url,key:signing.publicKey}})).rejects.toThrow()
    }
    await expect(BrowserExtensionUpdates.open(f.root,{...f.options,source:{baseUrl:base,key:signing.privateKey}})).rejects.toThrow()
  })
  it('checks once, shares in-flight request, stages separately and persists trust across process-equivalent reopen',async()=>{
    const f=await fixture(),one=f.service.check(),two=f.service.check()
    expect(one).toBe(two);expect(await one).toBe('fresh')
    expect(await f.service.check()).toBe('rate-limited')
    expect(await f.service.stageLatest(id)).toMatchObject({digest:d1.digest})
    expect(await f.service.verifyForActivation(d1)).toContain(d1.digest)
    expect((await f.open()).isReviewed(d1)).toBe(true)
    f.setFeed(index2);f.advance(61)
    expect(await f.service.check(true)).toBe('fresh')
    expect(await f.service.stageLatest(id,d1)).toMatchObject({digest:d2.digest})
    expect(f.service.rollbackCandidate(d2)?.digest).toBe(d1.digest)
    expect(await readFile(join(f.root,'packages',d1.digest,'files','fixture.js'),'utf8')).toBe('// version 1.0')
    expect((await f.open()).latest(id)?.digest).toBe(d2.digest)
    await expect(f.service.stageLatest(id,d2)).rejects.toThrow()
  })
  it('preserves global/account grants for identical policy, requires new notice on changed policy and pins trusted old contexts',async()=>{
    const f=await fixture(),u=f.service
    await u.check();await u.stageLatest(id)
    const r=await f.registry();await r.install(d1);await r.setGlobal(id,true);await r.setAccount(id,a,true,d1.policyDigest)
    f.setFeed(index2);f.advance(61);await u.check(true);await u.stageLatest(id,d1)
    expect(r.desired(id,a,game)?.digest).toBe(d1.digest) // staging alone is not activation
    await r.promote(d2)
    expect(r.desired(id,a,game)?.digest).toBe(d2.digest);expect(r.desired(id,b,game)).toBeNull()
    expect(r.desiredPinned(d1,a,game)?.digest).toBe(d1.digest)
    await expect(r.promote(d1)).rejects.toThrow()
    f.setFeed(index3);f.advance(61);await u.check(true);await u.stageLatest(id,d2);await r.promote(d3)
    expect(r.desired(id,a,game)).toBeNull()
    expect(r.desiredPinned(d2,a,game)?.digest).toBe(d2.digest)
    await expect(r.setAccount(id,a,true,d2.policyDigest)).rejects.toThrow()
    await r.setAccount(id,a,true,d3.policyDigest)
    expect(r.desired(id,a,game)?.digest).toBe(d3.digest)
    expect(r.desiredPinned(d2,a,game)).toBeNull()
    expect((await f.registry()).desired(id,a,game)?.digest).toBe(d3.digest)
  })
  it('notifies synchronously with the intersection of durable and next authenticated trust',async()=>{
    const f=await fixture(),observed:Array<{old:boolean;newer:boolean;latest:string|null}>=[]
    const u=await BrowserExtensionUpdates.open(f.root,{...f.options,onAuthorityChanged:()=>{
      observed.push({old:u.isReviewed(d1),newer:u.isReviewed(d2),latest:u.latest(id)?.digest??null})
    }})
    await u.check()
    observed.length=0
    f.advance(61);f.setFeed(index2)
    expect(await u.check(true)).toBe('fresh')
    expect(observed[0]).toEqual({old:true,newer:false,latest:null})
    expect(u.isReviewed(d2)).toBe(true)
    observed.length=0
    f.advance(61);f.setFeed(wire([v1.release,v2.release],3,[d1.digest]))
    expect(await u.check(true)).toBe('fresh')
    expect(observed[0]).toEqual({old:false,newer:true,latest:null})
  })
  it('keeps last valid trust on bad transport, expires offline and persists monotonic revocation',async()=>{
    const f=await fixture(),u=f.service
    await u.check();await u.stageLatest(id)
    f.setFeed(wire([v1.release,v2.release],2,[d1.digest]));f.advance(61)
    expect(await u.check(true)).toBe('fresh');expect(u.isReviewed(d1)).toBe(false)
    expect((await f.open()).isReviewed(d1)).toBe(false)
    f.setFeed(index1);f.advance(61)
    expect(await u.check(true)).toBe('unavailable');expect(u.isReviewed(d1)).toBe(false)
    f.offline();f.advance(61)
    expect(await u.check(true)).toBe('unavailable');expect(u.isReviewed(d2)).toBe(true)
    f.advance(86400*8);expect(u.isReviewed(d2)).toBe(false);expect(u.latest(id)).toBeNull()
    expect((await f.open()).snapshot().revision).toBe(2)
  })
  it('schedules startup and expiry, preserves the daily cadence, and stops idempotently',async()=>{
    const f=await fixture(),observed:boolean[]=[]
    f.setFeed(wire([v1.release],1,[],{expiresAt:now+125}))
    const u=await BrowserExtensionUpdates.open(f.root,{...f.options,onAuthorityChanged:()=>{observed.push(u.isReviewed(d1))}})
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
    let stop:()=>void=()=>undefined
    try{
      stop=u.startScheduler()
      expect(u.startScheduler()).toBe(stop)
      expect(await u.check()).toBe('fresh')
      expect(u.isReviewed(d1)).toBe(true)
      observed.length=0
      f.advance(120);await vi.advanceTimersByTimeAsync(120_000)
      expect(f.fetcher).toHaveBeenCalledTimes(1)
      expect(observed).toEqual([])
      f.advance(5);await vi.advanceTimersByTimeAsync(5000)
      expect(observed).toEqual([false])
      expect(u.isReviewed(d1)).toBe(false)
      expect(f.fetcher).toHaveBeenCalledTimes(1)
      stop();stop()
      f.advance(86_400);await vi.advanceTimersByTimeAsync(86_400_000)
      expect(f.fetcher).toHaveBeenCalledTimes(1)
      const absent=await BrowserExtensionUpdates.open(join(f.root,'inert'),{...f.options,source:null})
      absent.startScheduler()()
      expect(vi.getTimerCount()).toBe(0)
    }finally{stop();vi.useRealTimers()}
  })
  it('notifies all invalidations on a failed authenticated durable transaction',async()=>{
    const f=await fixture(),observed:boolean[]=[]
    const u=await BrowserExtensionUpdates.open(f.root,{...f.options,onAuthorityChanged:()=>{observed.push(u.isReviewed(d1))}})
    await u.check();observed.length=0
    await writeFile(join(f.root,'index.pending'),'unfinished')
    f.setFeed(index2);f.advance(61)
    expect(await u.check(true)).toBe('blocked')
    expect(observed).toEqual([true,false])
    expect(u.isReviewed(d1)).toBe(false)
    expect(u.snapshot().blocked).toBe(true)
  })
  it('persists an authenticated revocation even if immediate document teardown throws',async()=>{
    const f=await fixture();let failTeardown=false,notifications=0
    const u=await BrowserExtensionUpdates.open(f.root,{...f.options,onAuthorityChanged:()=>{
      notifications++
      if(failTeardown)throw Error('document teardown failed')
    }})
    await u.check();notifications=0;failTeardown=true
    f.setFeed(wire([v1.release,v2.release],2,[d1.digest]));f.advance(61)
    expect(await u.check(true)).toBe('blocked')
    expect(notifications).toBe(2)
    expect(u.isReviewed(d1)).toBe(false);expect(u.isReviewed(d2)).toBe(false)
    const reopened=await f.open()
    expect(reopened.snapshot().revision).toBe(2)
    expect(reopened.isReviewed(d1)).toBe(false);expect(reopened.isReviewed(d2)).toBe(true)
  })
  it('does not publish a staged package after same-process authenticated revocation',async()=>{
    const f=await fixture()
    let begin!:()=>void,release!:()=>void
    const begun=new Promise<void>(resolve=>{begin=resolve}),gate=new Promise<void>(resolve=>{release=resolve})
    const fetcher:typeof fetch=async(url,init)=>{
      if(String(url).includes('/packages/')){begin();await gate}
      return f.fetcher(url,init)
    }
    const u=await BrowserExtensionUpdates.open(f.root,{...f.options,fetcher})
    await u.check()
    const staged=u.stageLatest(id)
    const denied=expect(staged).rejects.toThrow()
    await begun
    try{
      f.setFeed(wire([v1.release,v2.release],2,[d1.digest]));f.advance(61)
      expect(await u.check(true)).toBe('fresh')
    }finally{release()}
    await denied
    await expect(u.verifyForActivation(d1)).rejects.toThrow()
    await expect(readFile(join(f.root,'packages',d1.digest,'files','fixture.js'))).rejects.toMatchObject({code:'ENOENT'})
  })
  it('rejects wrong bytes, unexpected files and durable unfinished index journal without silently falling back',async()=>{
    const f=await fixture(),u=f.service
    await u.check();f.override(Buffer.from('wrong'))
    await expect(u.stageLatest(id)).rejects.toThrow()
    await mkdir(join(f.root,'packages',d1.digest));await writeFile(join(f.root,'packages',d1.digest,'untrusted'),'x')
    await expect(u.stageLatest(id)).rejects.toThrow()
    await writeFile(join(f.root,'index.pending'),'unfinished')
    const reopened=await f.open();expect(reopened.snapshot().blocked).toBe(true);expect(reopened.isReviewed(d1)).toBe(false)
    expect(await reopened.check()).toBe('blocked')
  })
})


describe('BE1 main-owned browser extension coordinator',()=>{
  const identity=(accountId:string)=>[a,b].includes(accountId)?{account:{id:accountId,tabId:'fixture',homeUrl:game},tab:{id:'fixture',baseUrl:game}}:null
  function binding(accountId:string,runtimeKey:object={},failLatest=false){
    const contents=new Map<string,NativeExtensionInfo>();let alive=true
    const view:BrowserViewBinding={key:{},accountId,isAlive:()=>alive,isBlank:()=>true,isCurrent:()=>alive,isOnlyView:()=>true,runtime:{
      key:runtimeKey,list:()=>[...contents.values()],load:async(path,entry)=>{if(failLatest&&entry.version==='1.1')throw Error('synthetic native rejection');const result={id:entry.id,version:entry.version,path};contents.set(entry.id,result);return result},remove:entry=>{contents.delete(entry)}
    }}
    return {view,contents,close:()=>{alive=false}}
  }
  it('does not create a coordinator, directory, scheduler or transport without an approved source',async()=>{
    const f=await fixture()
    const closeDocument=vi.fn(),onFatal=vi.fn()
    expect(await BrowserExtensionCoordinator.open(null,{getAccount:identity,closeDocument,onFatal})).toBeNull()
    expect(f.fetcher).not.toHaveBeenCalled();expect(closeDocument).not.toHaveBeenCalled()
  })
  it('persists a separate startup block before a fatal native teardown handler runs',async()=>{
    const f=await fixture(),av=binding(a),fatal=vi.fn((durable:boolean)=>{
      expect(durable).toBe(true)
    })
    const c=await BrowserExtensionCoordinator.open({root:f.root,updates:f.options},{getAccount:identity,closeDocument:()=>{throw Error('synthetic teardown fault')},onFatal:fatal})
    if(!c)throw Error('missing coordinator')
    await c.command({kind:'checkUpdates'});await c.command({kind:'install',id});await c.command({kind:'setGlobal',id,enabled:true})
    await c.command({kind:'setAccount',id,accountId:a,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})
    expect(await c.lifecycle.prepare(av.view,game)).toBe('active')
    const result=await c.command({kind:'setAccount',id,accountId:a,enabled:false})
    expect(result.status).toBe('blocked');expect(fatal).toHaveBeenCalledExactlyOnceWith(true)
    expect(await readFile(join(f.root,'authority.fatal'),'utf8')).toContain('reviewed recovery required')
    const reopened=await f.open()
    expect(reopened.snapshot().blocked).toBe(true);expect(reopened.isReviewed(d1)).toBe(false)
    expect(await reopened.check()).toBe('blocked')
    av.close();c.lifecycle.retire(av.view)
  })
  it('does not lose a disable, home revoke or import revoke behind an in-flight grant',async()=>{
    const f=await fixture()
    const c=await BrowserExtensionCoordinator.open({root:f.root,updates:f.options},{getAccount:identity,closeDocument:vi.fn(),onFatal:vi.fn()})
    if(!c)throw Error('missing coordinator')
    await c.command({kind:'checkUpdates'});await c.command({kind:'install',id});await c.command({kind:'setGlobal',id,enabled:true})
    const enable=()=>c.command({kind:'setAccount',id,accountId:a,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})
    const grants=async()=>(await c.command({kind:'list'})).entries[0].grants
    const one=enable(),two=c.command({kind:'setAccount',id,accountId:a,enabled:false})
    expect((await one).status).toBe('ok');expect((await two).status).toBe('ok')
    expect(await grants()).toEqual([])
    const three=enable(),four=c.revokeAccount(a)
    await three;await four;expect(await grants()).toEqual([])
    const five=enable(),six=c.revokeAll()
    await five;await six;expect(await grants()).toEqual([])
    const globalOff=c.command({kind:'setGlobal',id,enabled:false}),globalOn=c.command({kind:'setGlobal',id,enabled:true})
    await globalOff;await globalOn
    expect((await c.command({kind:'list'})).entries[0].globalEnabled).toBe(true)
  })
  it('requires disclosure acknowledgement after a new policy is promoted for a blank account',async()=>{
    const f=await fixture(),av=binding(a),closed:string[]=[]
    const c=await BrowserExtensionCoordinator.open({root:f.root,updates:f.options},{getAccount:identity,closeDocument:view=>{closed.push(view.accountId);av.close()},onFatal:vi.fn()})
    if(!c)throw Error('missing coordinator')
    await c.command({kind:'checkUpdates'});await c.command({kind:'install',id});await c.command({kind:'setGlobal',id,enabled:true})
    await c.command({kind:'setAccount',id,accountId:a,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})
    expect(await c.lifecycle.prepare(av.view,game)).toBe('active')
    expect((await c.command({kind:'setAccount',id,accountId:a,enabled:true,acknowledgedPolicyDigest:'f'.repeat(64)})).status).toBe('error')
    expect(closed).toEqual([])
    f.setFeed(index3);f.advance(61)
    expect((await c.command({kind:'checkUpdates'})).entries[0].stagedVersion).toBe('1.2')
    av.close();c.lifecycle.retire(av.view)
    const next=binding(a);await c.prepareBoundary(next.view,game)
    expect(await c.lifecycle.prepare(next.view,game)).toBe('plain')
    const entry=(await c.command({kind:'list'})).entries[0]
    expect(entry.descriptor.disclosure.status).toBe('identified')
    expect(entry.grants[0].policyDigest).toBe(d1.policyDigest)
    expect((await c.command({kind:'setAccount',id,accountId:a,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})).status).toBe('error')
    expect((await c.command({kind:'setAccount',id,accountId:a,enabled:true,acknowledgedPolicyDigest:d3.policyDigest})).status).toBe('ok')
    next.close();expect(await c.lifecycle.prepare(binding(a).view,game)).toBe('active')
  })
  it('dispatches scoped preferences and promotes a staged release only at a verified blank reopen',async()=>{
    const f=await fixture(),av=binding(a),bv=binding(b),closed:string[]=[]
    const c=await BrowserExtensionCoordinator.open({root:f.root,updates:f.options},{getAccount:identity,closeDocument:view=>{closed.push(view.accountId);if(view===av.view)av.close();else if(view===bv.view)bv.close()},onFatal:()=>{throw Error('unexpected fatal')}})
    expect(c).not.toBeNull()
    if(!c)throw Error('missing configured coordinator')
    expect((await c.command({kind:'checkUpdates'})).status).toBe('ok')
    expect((await c.command({kind:'install',id})).entries[0]?.globalEnabled).toBe(false)
    expect((await c.command({kind:'setGlobal',id,enabled:true})).status).toBe('ok')
    expect((await c.command({kind:'setAccount',id,accountId:a,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})).status).toBe('ok')
    expect((await c.command({kind:'setAccount',id,accountId:b,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})).status).toBe('ok')
    expect(await c.lifecycle.prepare(av.view,game)).toBe('active')
    expect(await c.lifecycle.prepare(bv.view,game)).toBe('active')
    f.setFeed(index2);f.advance(61)
    const check=await c.command({kind:'checkUpdates'})
    expect(check.entries[0]).toMatchObject({descriptor:{version:'1.0'},stagedVersion:'1.1'})
    expect(av.contents.get(id)?.version).toBe('1.0');expect(bv.contents.get(id)?.version).toBe('1.0')
    av.close();c.lifecycle.retire(av.view)
    const next=binding(a)
    expect(c.needsBoundary(a,game)).toBe(true)
    await c.prepareBoundary(next.view,game)
    expect(await c.lifecycle.prepare(next.view,game)).toBe('active')
    expect(next.contents.get(id)?.version).toBe('1.1')
    expect(c.lifecycle.allowNavigation(bv.view,game)).toBe(true);expect(bv.contents.get(id)?.version).toBe('1.0')
    const revoke=c.command({kind:'setAccount',id,accountId:b,enabled:false})
    expect(closed).toEqual([b]);expect(bv.contents.size).toBe(0);expect(next.contents.size).toBe(1)
    expect((await revoke).status).toBe('ok')
    expect(await c.lifecycle.prepare(binding(b).view,game)).toBe('plain')
    next.close();c.lifecycle.retire(next.view)
  })

  it('records per-account native readiness durably and permits one signed last-good recovery on a new blank document',async()=>{
    const f=await fixture(),av=binding(a),bv=binding(b)
    const hooks={getAccount:identity,closeDocument:vi.fn(),onFatal:vi.fn()}
    const reopen=()=>BrowserExtensionCoordinator.open({root:f.root,updates:f.options},hooks)
    const c=(await reopen())!
    await c.command({kind:'checkUpdates'});await c.command({kind:'install',id});await c.command({kind:'setGlobal',id,enabled:true})
    for(const accountId of [a,b])await c.command({kind:'setAccount',id,accountId,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})
    expect((await c.prepareView(av.view,game)).status).toBe('active')
    expect((await f.registry()).snapshot().entries[0].grants.find(g=>g.accountId===a)?.lastGoodDigest).toBe(d1.digest)
    expect((await f.registry()).snapshot().entries[0].grants.find(g=>g.accountId===b)?.lastGoodDigest).toBeNull()
    av.close();c.lifecycle.retire(av.view)
    const restarted=(await reopen())!
    expect((await restarted.prepareView(bv.view,game)).status).toBe('active')
    f.setFeed(index2);f.advance(61)
    expect((await restarted.command({kind:'checkUpdates'})).entries[0].stagedVersion).toBe('1.1')
    const runtimeKey={}
    const fail=binding(a,runtimeKey,true)
    await restarted.prepareBoundary(fail.view,game)
    const failed=await restarted.prepareView(fail.view,game)
    expect(failed.status).toBe('retry')
    if(failed.status!=='retry')throw Error('missing recovery ticket')
    expect(fail.contents.size).toBe(0)
    const fallback=binding(a,runtimeKey)
    // The original document must be destroyed, not merely unloaded.
    expect((await restarted.prepareView(fallback.view,game,failed.ticket)).status).toBe('blocked')
    fail.close()
    // A ticket is consumed even by an invalid attempted use. A new explicit
    // open may generate a new bounded recovery opportunity.
    expect((await restarted.prepareView(fallback.view,game,failed.ticket)).status).toBe('blocked')
    fallback.close()
    const fresh=binding(a,runtimeKey,true)
    const retry=await restarted.prepareView(fresh.view,game)
    if(retry.status!=='retry')throw Error('missing retry')
    fresh.close()
    const next=binding(a,runtimeKey)
    expect((await restarted.prepareView(next.view,game,retry.ticket)).status).toBe('active')
    expect(next.contents.get(id)?.version).toBe('1.0')
    expect(bv.contents.get(id)?.version).toBe('1.0')
    expect(restarted.lifecycle.allowNavigation(bv.view,game)).toBe(true)
    expect((await restarted.command({kind:'list'})).entries[0].descriptor.version).toBe('1.1')
    expect((await restarted.prepareView(binding(a,runtimeKey).view,game,retry.ticket)).status).toBe('blocked')
    next.close();restarted.lifecycle.retire(next.view);bv.close();restarted.lifecycle.retire(bv.view)
  })
  it('never selects a downgrade for an account without last-good, or after revocation',async()=>{
    const f=await fixture(),av=binding(a),c=(await BrowserExtensionCoordinator.open({root:f.root,updates:f.options},{getAccount:identity,closeDocument:()=>av.close(),onFatal:vi.fn()}))!
    await c.command({kind:'checkUpdates'});await c.command({kind:'install',id});await c.command({kind:'setGlobal',id,enabled:true})
    for(const accountId of [a,b])await c.command({kind:'setAccount',id,accountId,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})
    expect((await c.prepareView(av.view,game)).status).toBe('active')
    av.close();c.lifecycle.retire(av.view)
    f.setFeed(index2);f.advance(61);await c.command({kind:'checkUpdates'})
    const failedB=binding(b,{},true);await c.prepareBoundary(failedB.view,game)
    expect((await c.prepareView(failedB.view,game)).status).toBe('plain')
    failedB.close()
    const key={},failedA=binding(a,key,true),retry=await c.prepareView(failedA.view,game)
    if(retry.status!=='retry')throw Error('missing retry')
    failedA.close()
    await c.command({kind:'setAccount',id,accountId:a,enabled:false})
    await c.command({kind:'setAccount',id,accountId:a,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})
    expect((await c.prepareView(binding(a,key).view,game,retry.ticket)).status).toBe('blocked')
  })

  it('prunes only signed historical packages, rechecks protected references and preserves unknown or tampered trees',async()=>{
    const f=await fixture(),u=f.service
    await u.check();await u.stageLatest(id)
    f.setFeed(index2);f.advance(61);await u.check(true);await u.stageLatest(id,d1)
    const old=join(f.root,'packages',d1.digest),latest=join(f.root,'packages',d2.digest),unknown=join(f.root,'packages','f'.repeat(64))
    await mkdir(unknown);await writeFile(join(unknown,'unowned.txt'),'keep')
    expect(await u.pruneUnused(()=>new Set([d1.digest]))).toBe(0)
    expect(await readFile(join(old,'files','fixture.js'),'utf8')).toBe('// version 1.0')
    await writeFile(join(old,'files','fixture.js'),'tampered')
    expect(await u.pruneUnused(()=>new Set())).toBe(0)
    expect(await readFile(join(old,'files','fixture.js'),'utf8')).toBe('tampered')
    await writeFile(join(old,'files','fixture.js'),'// version 1.0')
    let passes=0
    expect(await u.pruneUnused(()=>new Set(++passes>1?[d1.digest]:[]))).toBe(0)
    expect(await readFile(join(old,'files','fixture.js'),'utf8')).toBe('// version 1.0')
    expect(await u.pruneUnused(()=>new Set())).toBe(1)
    await expect(readFile(join(old,'files','fixture.js'))).rejects.toMatchObject({code:'ENOENT'})
    expect(await readFile(join(latest,'files','fixture.js'),'utf8')).toBe('// version 1.1')
    expect(await readFile(join(unknown,'unowned.txt'),'utf8')).toBe('keep')
  })
  it('protects last-good and live pinned packages until all accounts have safely upgraded',async()=>{
    const f=await fixture(),av=binding(a),bv=binding(b)
    const c=(await BrowserExtensionCoordinator.open({root:f.root,updates:f.options},{getAccount:identity,closeDocument:vi.fn(),onFatal:vi.fn()}))!
    await c.command({kind:'checkUpdates'});await c.command({kind:'install',id});await c.command({kind:'setGlobal',id,enabled:true})
    for(const accountId of [a,b])await c.command({kind:'setAccount',id,accountId,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})
    expect((await c.prepareView(av.view,game)).status).toBe('active');expect((await c.prepareView(bv.view,game)).status).toBe('active')
    f.setFeed(index2);f.advance(61);await c.command({kind:'checkUpdates'})
    av.close();c.lifecycle.retire(av.view)
    const nextA=binding(a);await c.prepareBoundary(nextA.view,game);expect((await c.prepareView(nextA.view,game)).status).toBe('active')
    const old=join(f.root,'packages',d1.digest,'files','fixture.js')
    f.advance(61);await c.command({kind:'checkUpdates'})
    expect(await readFile(old,'utf8')).toBe('// version 1.0')
    bv.close();c.lifecycle.retire(bv.view)
    f.advance(61);await c.command({kind:'checkUpdates'})
    expect(await readFile(old,'utf8')).toBe('// version 1.0')
    const nextB=binding(b);expect((await c.prepareView(nextB.view,game)).status).toBe('active')
    f.advance(61);await c.command({kind:'checkUpdates'})
    await expect(readFile(old)).rejects.toMatchObject({code:'ENOENT'})
    expect(nextA.contents.get(id)?.version).toBe('1.1');expect(nextB.contents.get(id)?.version).toBe('1.1')
    nextA.close();c.lifecycle.retire(nextA.view);nextB.close();c.lifecycle.retire(nextB.view)
  })
  it('only requests targeted preference reopen after durable settlement, and cancels on destructive revoke',async()=>{
    const f=await fixture(),av=binding(a),bv=binding(b),events:string[]=[]
    const c=(await BrowserExtensionCoordinator.open({root:f.root,updates:f.options},{
      getAccount:identity,closeDocument:view=>{events.push('close '+view.accountId);if(view===av.view)av.close();else bv.close()},
      prepareReopen:view=>({cancel:()=>events.push('cancel '+view.accountId),finish:async allowed=>{
        expect(allowed()).toBe(true);expect(view.isAlive()).toBe(false)
        const durable=await f.registry();expect(durable.snapshot().entries[0].grants.some(g=>g.accountId===view.accountId)).toBe(false)
        events.push('reopen '+view.accountId)
      }}),onFatal:vi.fn()
    }))!
    await c.command({kind:'checkUpdates'});await c.command({kind:'install',id});await c.command({kind:'setGlobal',id,enabled:true})
    for(const accountId of [a,b])await c.command({kind:'setAccount',id,accountId,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})
    expect((await c.prepareView(av.view,game)).status).toBe('active');expect((await c.prepareView(bv.view,game)).status).toBe('active')
    const disable=c.command({kind:'setAccount',id,accountId:a,enabled:false})
    expect(events).toEqual(['close '+a]);expect(bv.contents.size).toBe(1)
    expect((await disable).status).toBe('ok');expect(events).toEqual(['close '+a,'reopen '+a])
    const other=c.command({kind:'setAccount',id,accountId:b,enabled:false}),destructive=c.revokeAccount(b)
    await Promise.all([other,destructive])
    expect(events).toEqual(['close '+a,'reopen '+a,'close '+b,'cancel '+b])
  })
})

describe('BE1 real anonymous loopback transport',()=>{
  type Mode='ok'|'redirect'|'large-header'|'large-stream'|'status'|'hang-headers'|'hang-body'
  async function transport(){
    const f=await fixture()
    let mode:Mode='ok',clock=now,feed:Buffer=index1,redirectHits=0,invalidHeaders=0
    const redirect=createServer((_req,res)=>{redirectHits++;res.writeHead(200);res.end('forbidden')})
    const listen=async(server:Server)=>{
      await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
      const addr=server.address()
      if(!addr||typeof addr==='string')throw Error('Missing fixture address')
      return 'http://127.0.0.1:'+addr.port
    }
    const remote=await listen(redirect)
    const server=createServer((req,res)=>{
      if(req.method!=='GET'||req.headers.cookie||req.headers.authorization||req.headers.referer)invalidHeaders++
      const isIndex=req.url==='/extensions/index.json'
      const pkg=[v1,v2,v3].find(p=>req.url==='/extensions/packages/'+p.release.descriptor.digest+'.json')
      if(!isIndex&&!pkg){res.writeHead(404);res.end();return}
      const data=isIndex?feed:pkg!.bytes,max=isIndex?browserUpdateLimits.wireBytes:pkg!.release.descriptor.bytes
      if(mode==='redirect'){res.writeHead(302,{location:remote+'/forbidden'});res.end();return}
      if(mode==='status'){res.writeHead(503);res.end();return}
      if(mode==='large-header'){res.writeHead(200,{'content-length':max+1});res.flushHeaders();return}
      if(mode==='large-stream'){res.writeHead(200,{'transfer-encoding':'chunked'});res.write(Buffer.alloc(max));res.end(Buffer.from('x'));return}
      if(mode==='hang-headers')return
      if(mode==='hang-body'){res.writeHead(200,{'transfer-encoding':'chunked'});res.write('{');return}
      res.writeHead(200,{'content-length':data.length,'content-type':'application/json'});res.end(data)
    })
    const origin=await listen(server)
    const u=await BrowserExtensionUpdates.open(f.root,{source:{baseUrl:origin+'/extensions/',key:signing.publicKey},engineMajor:45,now:()=>clock,allowLoopback:true})
    return {f,u,setMode:(value:Mode)=>{mode=value},advance:()=>{clock+=61},setFeed:(value:Buffer)=>{feed=value},
      verify:()=>{expect(redirectHits).toBe(0);expect(invalidHeaders).toBe(0)},
      close:()=>Promise.all([server,redirect].map(s=>new Promise<void>(resolve=>{s.close(()=>resolve());s.closeAllConnections()})))}
  }
  it('rejects actual HTTP redirect, error status, oversized headers and chunked overrun without replacing signed trust',async()=>{
    const t=await transport()
    try{
      expect(await t.u.check()).toBe('fresh')
      await t.u.stageLatest(id)
      const before=await readFile(join(t.f.root,'reviewed-index.json'))
      t.setFeed(index2)
      for(const mode of ['redirect','status','large-header','large-stream'] as const){
        t.setMode(mode);t.advance()
        expect(await t.u.check(true)).toBe('unavailable')
        expect(t.u.isReviewed(d1)).toBe(true);expect(t.u.isReviewed(d2)).toBe(false)
        expect(await readFile(join(t.f.root,'reviewed-index.json'))).toEqual(before)
      }
      t.setMode('ok');t.advance();expect(await t.u.check(true)).toBe('fresh')
      for(const mode of ['redirect','large-header','large-stream'] as const){
        t.setMode(mode)
        await expect(t.u.stageLatest(id,d1)).rejects.toThrow()
        await expect(readFile(join(t.f.root,'packages',d2.digest,'bundle.json'))).rejects.toMatchObject({code:'ENOENT'})
        expect(await t.u.verifyForActivation(d1)).toContain(d1.digest)
      }
      t.setMode('ok');expect((await t.u.stageLatest(id,d1)).digest).toBe(d2.digest)
      t.verify()
    }finally{await t.close()}
  },20000)
  it('aborts actual stalled headers and an unfinished streaming package at the existing 10s transport deadline',async()=>{
    const t=await transport()
    try{
      expect(await t.u.check()).toBe('fresh');await t.u.stageLatest(id)
      t.setMode('hang-headers');t.advance()
      const headerStart=performance.now()
      expect(await t.u.check(true)).toBe('unavailable')
      expect(performance.now()-headerStart).toBeGreaterThanOrEqual(9000)
      expect(t.u.isReviewed(d1)).toBe(true)
      t.setFeed(index2);t.setMode('ok');t.advance();expect(await t.u.check(true)).toBe('fresh')
      t.setMode('hang-body')
      const bodyStart=performance.now()
      await expect(t.u.stageLatest(id,d1)).rejects.toThrow()
      expect(performance.now()-bodyStart).toBeGreaterThanOrEqual(9000)
      await expect(readFile(join(t.f.root,'packages',d2.digest,'bundle.json'))).rejects.toMatchObject({code:'ENOENT'})
      expect(await t.u.verifyForActivation(d1)).toContain(d1.digest)
      t.setMode('ok');expect((await t.u.stageLatest(id,d1)).digest).toBe(d2.digest)
      t.verify()
    }finally{await t.close()}
  },30000)
})
describe('BE1 bounded cache maintenance',()=>{
  it('never follows a junction/symlink replacing a signed digest directory',async()=>{
    const f=await fixture(),u=f.service
    await u.check();await u.stageLatest(id)
    f.setFeed(index2);f.advance(61);await u.check(true);await u.stageLatest(id,d1)
    const path=join(f.root,'packages',d1.digest),outside=join(f.root,'sentinel')
    await rename(path,outside)
    await symlink(outside,path,process.platform==='win32'?'junction':'dir')
    expect(await u.pruneUnused(()=>new Set())).toBe(0)
    expect((await lstat(path)).isSymbolicLink()).toBe(true)
    expect(await readFile(join(outside,'files','fixture.js'),'utf8')).toBe('// version 1.0')
    expect(await u.verifyForActivation(d2)).toContain(d2.digest)
  })
  it('limits each pass to two historical trees and interlocks concurrent staging and checking',async()=>{
    const f=await fixture(),u=f.service
    await u.check();await u.stageLatest(id)
    f.setFeed(index2);f.advance(61);await u.check(true);await u.stageLatest(id,d1)
    f.setFeed(index3);f.advance(61);await u.check(true);await u.stageLatest(id,d2)
    f.setFeed(wire([v1.release,v2.release,v3.release,v4.release],4));f.advance(61);await u.check(true);await u.stageLatest(id,d3)
    const cleanup=u.pruneUnused(()=>new Set())
    expect(await u.check(true)).toBe('rate-limited')
    await expect(u.stageLatest(id)).rejects.toThrow()
    expect(await cleanup).toBe(2)
    expect(await u.pruneUnused(()=>new Set())).toBe(1)
    for(const d of [d1,d2,d3])await expect(readFile(join(f.root,'packages',d.digest,'bundle.json'))).rejects.toMatchObject({code:'ENOENT'})
    expect(await u.verifyForActivation(v4.release.descriptor)).toContain(v4.release.descriptor.digest)
  })
})
