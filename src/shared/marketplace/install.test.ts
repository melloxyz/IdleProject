import {createHash} from 'node:crypto'
import {describe,expect,it} from 'vitest'
import {inspectPackageText} from '../../main/extensions/localPackage'
import {downloadMarketplacePackage,selectInstallRelease} from '../../main/marketplace/install'
import {parseMarketplaceCatalog,marketplaceAsset} from './catalog'
import type {MarketplaceView} from './view'

const now=1800000000
const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex')
const manifest={schemaVersion:1,id:'example.reader',version:'1.0.0',engine:'>=0.4.0 <1.0.0',name:{en:'Reader'},description:{en:'Synthetic'},scope:{kind:'universal'},permissions:['panel.render'],files:[]}
const bytes=Buffer.from(JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(manifest)).toString('base64')}]}))
const pkg=inspectPackageText(bytes.toString())
const release={manifest:pkg.manifest,sha256:sha(bytes),size:bytes.length,sourceCommit:'a'.repeat(40),releaseId:1,assetId:1}
const catalog=parseMarketplaceCatalog(Buffer.from(JSON.stringify({schemaVersion:1,revision:1,issuedAt:now,expiresAt:now+1000,entries:[{publisher:{namespace:'example',githubId:123,githubLogin:'example'},category:'utilities',releases:[release]}],revocations:[]})))
const digest='b'.repeat(64)
const view:MarketplaceView={status:'fresh',catalog,catalogDigest:digest,revokedDigests:[],checkedAt:now,fresh:true}
const request={kind:'install' as const,id:manifest.id,sha256:pkg.digest,catalogDigest:digest,previousDigest:null}
describe('CM4 package selection and bounded download',()=>{
  it('binds selection to exact catalog and previous digest; rejects stale, revoked or incompatible choices',()=>{
    expect(selectInstallRelease(view,request,'0.4.21',[]).release.sha256).toBe(pkg.digest)
    for(const patch of [{fresh:false},{catalogDigest:'c'.repeat(64)},{revokedDigests:[pkg.digest]}])expect(()=>selectInstallRelease({...view,...patch},request,'0.4.21',[])).toThrow()
    expect(()=>selectInstallRelease(view,request,'1.0.0',[])).toThrow()
    expect(()=>selectInstallRelease(view,request,'0.4.21',[{manifest:pkg.manifest,digest:pkg.digest}])).toThrow()
  })
  it('downloads exact bytes from fixed release URL and one restricted asset redirect',async()=>{
    const seen:string[]=[]
    const redirect='https://release-assets.githubusercontent.com/github-production-release-asset-123/abcdef?token=synthetic'
    const fetcher:typeof fetch=async(url,opts)=>{
      seen.push(String(url));expect(opts?.credentials).toBe('omit');expect(opts?.redirect).toBe('manual');expect(opts?.referrerPolicy).toBe('no-referrer')
      return seen.length===1?new Response(null,{status:302,headers:{location:redirect}}):new Response(bytes)
    }
    expect((await downloadMarketplacePackage(catalog.entries[0].releases[0],'0.4.21',fetcher)).digest).toBe(pkg.digest)
    expect(seen).toEqual([marketplaceAsset(release),redirect])
  })
  it('rejects redirects to arbitrary hosts/paths, second redirects, length/hash/manifest mismatches',async()=>{
    for(const location of ['https://evil.test/a','http://release-assets.githubusercontent.com/github-production-release-asset-1/a','https://release-assets.githubusercontent.com/other','https://user@release-assets.githubusercontent.com/github-production-release-asset-1/a']){
      await expect(downloadMarketplacePackage(release,'0.4.21',async()=>new Response(null,{status:302,headers:{location}}))).rejects.toThrow()
    }
    await expect(downloadMarketplacePackage(release,'0.4.21',async()=>new Response(null,{status:302,headers:{location:'https://release-assets.githubusercontent.com/github-production-release-asset-1/a'}}))).rejects.toThrow()
    for(const body of [Buffer.concat([bytes,Buffer.from(' ')]),Buffer.alloc(bytes.length),bytes.subarray(0,-1)])await expect(downloadMarketplacePackage(release,'0.4.21',async()=>new Response(body))).rejects.toThrow()
    await expect(downloadMarketplacePackage({...release,manifest:{...pkg.manifest,description:{en:'Different'}}},'0.4.21',async()=>new Response(bytes))).rejects.toThrow()
  })
})

import {generateKeyPairSync,sign} from 'node:crypto'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {MarketplaceCatalogService} from '../../main/marketplace/service'
import {ExtensionRegistry} from '../../main/extensions/registry'
const rootKey=generateKeyPairSync('ed25519'),publication=generateKeyPairSync('ed25519')
const delegation=Buffer.from(JSON.stringify({schemaVersion:1,epoch:1,issuedAt:now-60,expiresAt:now+86400,firstRevision:1,lastRevision:100,publicKey:publication.publicKey.export({type:'spki',format:'der'}).toString('base64')}))
const signDoc=(role:string,b:Buffer,key:typeof rootKey.privateKey)=>sign(null,Buffer.concat([Buffer.from('IdleProject-Marketplace/v1/'+role+'\0'),b]),key).toString('base64')
function signedCatalog(revision:number,revoked=false,issuedAt=now){
  const cb=Buffer.from(JSON.stringify({...catalog,revision,issuedAt,expiresAt:issuedAt+1000,revocations:revoked?[{id:manifest.id,version:manifest.version,sha256:pkg.digest,reason:'security'}]:[]}))
  return Buffer.from(JSON.stringify({schemaVersion:1,delegation:delegation.toString('base64'),delegationSignature:signDoc('delegation',delegation,rootKey.privateKey),catalog:cb.toString('base64'),catalogSignature:signDoc('catalog',cb,publication.privateKey)}))
}
async function temp(run:(dir:string)=>Promise<void>){
  const dir=await mkdtemp(join(tmpdir(),'idle-marketplace-install-'))
  try{await run(dir)}finally{await rm(dir,{recursive:true,force:true})}
}
describe('CM4 serialized install and runtime policy',()=>{
  it('persists reviewed provenance, refuses stale review, never auto-grants and retains revocations after restart',async()=>temp(async dir=>{
    let wire=signedCatalog(1), time=now
    let service=new MarketplaceCatalogService(join(dir,'trust'),rootKey.publicKey,()=>time,async()=>new Response(wire))
    const initial=await service.refresh()
    const policy:Parameters<typeof ExtensionRegistry.open>[3]=(p,source,operation)=>service.packageAllowed(p,source,operation)
    let registry=await ExtensionRegistry.open(dir,'0.4.21',()=> 'https://example.test',policy)
    const req={...request,catalogDigest:initial.catalogDigest!}
    const review=registry.reviewMarketplace(pkg)
    expect(review.previousDigest).toBeNull()
    await expect(registry.installMarketplace(pkg,{digest:pkg.digest,previousDigest:'f'.repeat(64)},'marketplace-community',()=>true)).rejects.toThrow()
    await service.withFreshCatalog(req.catalogDigest,async current=>{
      const choice=selectInstallRelease(current,req,'0.4.21',registry.list())
      expect(choice.release.sha256).toBe(pkg.digest)
      await registry.installMarketplace(pkg,review,'marketplace-community',()=>service.currentCatalogFresh(req.catalogDigest))
    })
    expect(registry.list()[0].provenance).toBe('marketplace-community')
    expect(registry.list()[0].consents).toEqual([])
    expect(registry.supportPublicExtensions()).toEqual([{id:manifest.id,version:manifest.version}])
    registry=await ExtensionRegistry.open(dir,'0.4.21',()=> 'https://example.test',policy)
    expect(registry.list()[0].provenance).toBe('marketplace-community')
    const account='a0b1c2d3-e4f5-4678-9abc-0123456789ab'
    await registry.enable(manifest.id,account,'https://example.test',['panel.render'],pkg.digest)
    expect(registry.authority(manifest.id,account)).not.toBeNull()
    expect(registry.supportPublicExtensions()).toEqual([{id:manifest.id,version:manifest.version}])
    time=now+1000
    expect(registry.supportPublicExtensions()).toEqual([])
    expect(registry.authority(manifest.id,account)).not.toBeNull()
    await expect(service.withFreshCatalog(req.catalogDigest,async()=>true)).rejects.toThrow()
    time=now+1001
    wire=signedCatalog(2,true,time)
    await service.refresh(true)
    expect(registry.authority(manifest.id,account)).toBeNull()
    const file=join(dir,'copy.idleext');await writeFile(file,bytes)
    await expect(registry.review(file)).rejects.toThrow()
    service=new MarketplaceCatalogService(join(dir,'trust'),rootKey.publicKey,()=>time,async()=>new Response(signedCatalog(3,false,time)))
    await service.refresh(true)
    expect(registry.authority(manifest.id,account)).toBeNull()
    expect(service.packageAllowed(pkg,'local-unverified','install')).toBe(false)
  }))
  it('denies marketplace provenance with no trust anchor, retains local behavior and fails closed on invalid storage',async()=>temp(async dir=>{
    const service=new MarketplaceCatalogService(join(dir,'trust'),null,()=>now)
    await service.inspect()
    expect(service.packageAllowed(pkg,'marketplace-community','runtime')).toBe(false)
    expect(service.packageAllowed(pkg,'local-unverified','install')).toBe(true)
    const registry=await ExtensionRegistry.open(dir,'0.4.21',()=>undefined,(p,s,o)=>service.packageAllowed(p,s,o))
    await expect(registry.installMarketplace(pkg,{digest:pkg.digest,previousDigest:null},'marketplace-community',()=>true)).rejects.toThrow()
    expect(registry.list()).toEqual([])
  }))
})

import {installFromMarketplace} from '../../main/marketplace/transaction'
import {validateMarketplaceInstall} from './request'
describe('CM4 native confirmation boundary',()=>{
  it('cancels without writing and rejects catalog changes during confirmation',async()=>temp(async dir=>{
    let wire=signedCatalog(1)
    const service=new MarketplaceCatalogService(join(dir,'trust'),rootKey.publicKey,()=>now,async()=>new Response(wire))
    const v=await service.refresh()
    const registry=await ExtensionRegistry.open(dir,'0.4.21',()=>undefined,(p,s,o)=>service.packageAllowed(p,s,o))
    const req={...request,catalogDigest:v.catalogDigest!}
    const opts={request:req,service,registry,host:'0.4.21',active:()=>true,beforeCommit:()=>undefined,fetcher:async()=>new Response(bytes)}
    expect(await installFromMarketplace({...opts,confirm:async()=>false})).toBe('cancelled')
    expect(registry.list()).toEqual([])
    await expect(installFromMarketplace({...opts,confirm:async()=>{wire=signedCatalog(2);await service.refresh(true);return true}})).rejects.toThrow()
    expect(registry.list()).toEqual([])
    const next=await service.inspect()
    expect(await installFromMarketplace({...opts,request:{...req,catalogDigest:next.catalogDigest!},confirm:async()=>true})).toBe('ok')
    expect(registry.list()[0].consents).toEqual([])
  }))
  it('validates exact install IPC shape and rejects renderer-supplied paths or URLs',()=>{
    expect(validateMarketplaceInstall(request)).toBe(true)
    for(const x of [{...request,url:'https://evil.test'},{...request,path:'x'},{...request,previousDigest:undefined},{...request,sha256:'bad'}])expect(validateMarketplaceInstall(x)).toBe(false)
  })
})

describe('CM4 regression coverage',()=>{
  it('updates the exact installed version, resets every consent and rejects replacing a mismatched local identity',async()=>temp(async dir=>{
    const newerManifest={...manifest,version:'1.1.0'}
    const newerBytes=Buffer.from(JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(newerManifest)).toString('base64')}]}))
    const newer=inspectPackageText(newerBytes.toString())
    const nextRelease={...release,manifest:newer.manifest,sha256:newer.digest,size:newerBytes.length,releaseId:2,assetId:2}
    const cb=Buffer.from(JSON.stringify({...catalog,revision:2,entries:[{...catalog.entries[0],releases:[release,nextRelease]}]}))
    const nextWire=Buffer.from(JSON.stringify({schemaVersion:1,delegation:delegation.toString('base64'),delegationSignature:signDoc('delegation',delegation,rootKey.privateKey),catalog:cb.toString('base64'),catalogSignature:signDoc('catalog',cb,publication.privateKey)}))
    let wire=signedCatalog(1)
    const service=new MarketplaceCatalogService(join(dir,'trust'),rootKey.publicKey,()=>now,async()=>new Response(wire))
    const first=await service.refresh()
    const registry=await ExtensionRegistry.open(dir,'0.4.21',()=> 'https://example.test',(p,s,o)=>service.packageAllowed(p,s,o))
    const opts={service,registry,host:'0.4.21',active:()=>true,beforeCommit:()=>undefined,confirm:async()=>true}
    await installFromMarketplace({...opts,request:{...request,catalogDigest:first.catalogDigest!},fetcher:async()=>new Response(bytes)})
    const accounts=['a0b1c2d3-e4f5-4678-9abc-0123456789ab','a0b1c2d3-e4f5-4678-9abc-0123456789ac']
    for(const account of accounts)await registry.enable(manifest.id,account,'https://example.test',['panel.render'],pkg.digest)
    wire=nextWire
    const next=await service.refresh(true)
    const req={...request,sha256:newer.digest,catalogDigest:next.catalogDigest!,previousDigest:pkg.digest}
    expect(()=>selectInstallRelease(next,req,'0.4.21',[{manifest:pkg.manifest,digest:'f'.repeat(64)}])).toThrow()
    expect(await installFromMarketplace({...opts,request:req,fetcher:async()=>new Response(newerBytes)})).toBe('ok')
    expect(registry.list()[0].manifest.version).toBe('1.1.0')
    expect(registry.list()[0].consents).toEqual([])
    expect(accounts.every(a=>registry.authority(manifest.id,a)===null)).toBe(true)
  }))
  it('blocks a revoked local copy even under a different digest and fails closed after damaged trust history',async()=>temp(async dir=>{
    const trust=join(dir,'trust')
    let service=new MarketplaceCatalogService(trust,rootKey.publicKey,()=>now,async()=>new Response(signedCatalog(1,true)))
    await service.refresh()
    const registry=await ExtensionRegistry.open(dir,'0.4.21',()=>undefined,(p,s,o)=>service.packageAllowed(p,s,o))
    const file=join(dir,'copy.idleext')
    await writeFile(file,Buffer.concat([bytes,Buffer.from(' ')]))
    expect(inspectPackageText(bytes.toString()+' ').digest).not.toBe(pkg.digest)
    await expect(registry.review(file)).rejects.toThrow('package blocked')
    await writeFile(join(trust,'marketplace-pointer.json'),'corrupt')
    service=new MarketplaceCatalogService(trust,rootKey.publicKey,()=>now,async()=>new Response(signedCatalog(2)))
    expect((await service.inspect()).status).toBe('storage-error')
    const unknown=inspectPackageText(JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify({...manifest,id:'another.panel'})).toString('base64')}]}))
    expect(service.packageAllowed(unknown,'local-unverified','install')).toBe(false)
    expect(service.packageAllowed(pkg,'marketplace-community','runtime')).toBe(false)
  }))
  it('suspends known sensitive packages at expiry even if locally imported',async()=>temp(async dir=>{
    // Synthetic reviewed provider manifest; no real game, session or network.
    const providerManifest={...manifest,id:'idleproject.pokeidle',scope:{kind:'game',origins:['https://pokeidle.io']},permissions:['panel.render','game.state.read'],files:[{path:'dashboard.json',size:100,sha256:'c'.repeat(64)}]}
    const sensitiveRelease={...release,manifest:providerManifest,sha256:'d'.repeat(64)}
    const cb=Buffer.from(JSON.stringify({...catalog,entries:[{publisher:{namespace:'idleproject',githubId:93786073,githubLogin:'melloxyz'},category:'dashboards',releases:[sensitiveRelease]}]}))
    const wire=Buffer.from(JSON.stringify({schemaVersion:1,delegation:delegation.toString('base64'),delegationSignature:signDoc('delegation',delegation,rootKey.privateKey),catalog:cb.toString('base64'),catalogSignature:signDoc('catalog',cb,publication.privateKey)}))
    let time=now
    const service=new MarketplaceCatalogService(join(dir,'trust'),rootKey.publicKey,()=>time,async()=>new Response(wire))
    const v=await service.refresh()
    expect(v.fresh).toBe(true)
    const identity={manifest:v.catalog!.entries[0].releases[0].manifest,digest:sensitiveRelease.sha256}
    expect(service.packageAllowed(identity,'marketplace-official','runtime')).toBe(true)
    time=now+1000
    expect(service.packageAllowed(identity,'marketplace-official','runtime')).toBe(false)
    expect(service.packageAllowed(identity,'local-unverified','runtime')).toBe(false)
    expect(service.packageAllowed(identity,'marketplace-community','runtime')).toBe(false)
  }))
})

import {readFile,mkdir} from 'node:fs/promises'
import {buildLocalExtension} from '../../sdk/extensionSdk'
describe('CM5 real historical Companion package upgrade',()=>{
  it.each(['lf','crlf'])('migrates known %s bytes only with confirmation and clears all consent',async mode=>temp(async dir=>{
    const source=join(dir,'source');await mkdir(source)
    const upstream=join(process.cwd(),'extensions','pokeidle-companion')
    for(const file of ['extension.json','dashboard.json']){
      const canonical=(await readFile(join(upstream,file),'utf8')).replace(/\r\n/g,'\n')
      const legacy=file==='extension.json'?canonical.replace('"version": "0.3.1"','"version": "0.3.0"'):canonical
      await writeFile(join(source,file),mode==='crlf'?legacy.replace(/\n/g,'\r\n'):legacy)
    }
    const previous=await buildLocalExtension(source,'0.4.22')
    expect(previous.digest).toBe(mode==='lf'?'bf360b9370cc1c9498f1ff75b3d7cf4692b0e4f582a59fecfc730456593decfe':'36e98a8701c0a8763d841ba59283b6c6ecc59cbfb3f7fa75a24a0475407bd175')
    const current=await buildLocalExtension(upstream,'0.4.22')
    const payload=Buffer.from(current.text)
    const target={manifest:current.manifest,sha256:current.digest,size:payload.length,sourceCommit:'a'.repeat(40),releaseId:1,assetId:1}
    const cb=Buffer.from(JSON.stringify({...catalog,entries:[{publisher:{namespace:'idleproject',githubId:93786073,githubLogin:'melloxyz'},category:'game-specific',releases:[target]}]}))
    const wire=Buffer.from(JSON.stringify({schemaVersion:1,delegation:delegation.toString('base64'),delegationSignature:signDoc('delegation',delegation,rootKey.privateKey),catalog:cb.toString('base64'),catalogSignature:signDoc('catalog',cb,publication.privateKey)}))
    const service=new MarketplaceCatalogService(join(dir,'trust'),rootKey.publicKey,()=>now,async()=>new Response(wire))
    const view=await service.refresh()
    const registry=await ExtensionRegistry.open(dir,'0.4.22',()=> 'https://pokeidle.io',(p,s,o)=>service.packageAllowed(p,s,o))
    const file=join(dir,'previous.idleext');await writeFile(file,previous.text)
    await registry.install(file,await registry.review(file))
    const account='a0b1c2d3-e4f5-4678-9abc-0123456789ab'
    await registry.enable(previous.manifest.id,account,'https://pokeidle.io',['panel.render','game.state.read'],previous.digest)
    expect(registry.authority(previous.manifest.id,account)).not.toBeNull()
    const req={kind:'install' as const,id:current.manifest.id,sha256:current.digest,catalogDigest:view.catalogDigest!,previousDigest:previous.digest}
    const opts={request:req,service,registry,host:'0.4.22',active:()=>true,beforeCommit:()=>undefined,fetcher:async()=>new Response(payload)}
    expect(await installFromMarketplace({...opts,confirm:async(selection,review)=>{expect(selection.legacyMigration).toBe(true);expect(review.previousDigest).toBe(previous.digest);return false}})).toBe('cancelled')
    expect(registry.list()[0].digest).toBe(previous.digest)
    expect(registry.authority(previous.manifest.id,account)).not.toBeNull()
    expect(await installFromMarketplace({...opts,confirm:async()=>true})).toBe('ok')
    expect(registry.list()[0].provenance).toBe('marketplace-official')
    expect(registry.list()[0].digest).toBe(current.digest)
    expect(registry.list()[0].consents).toEqual([])
    expect(registry.authority(current.manifest.id,account)).toBeNull()
  }))
})

describe('observed GitHub public release CDN format',()=>{
  it('accepts only the observed numeric repository and UUID path while verifying bytes',async()=>{
    const good='https://release-assets.githubusercontent.com/github-production-release-asset/1484664869/64bac378-5a07-41c4-961e-7095b475988f?token=synthetic'
    for(const url of [good,good.replace('/1484664869/','/evil/'),good.replace('64bac378-5a07-41c4-961e-7095b475988f','arbitrary'),good.replace('release-assets.githubusercontent.com','evil.invalid')]){
      let calls=0
      const result=downloadMarketplacePackage(release,'0.4.22',async()=>++calls===1?new Response(null,{status:302,headers:{location:url}}):new Response(bytes))
      if(url===good)expect((await result).digest).toBe(pkg.digest)
      else await expect(result).rejects.toThrow()
    }
  })
})
