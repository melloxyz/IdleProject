import {createHash,generateKeyPairSync} from 'node:crypto'
import {mkdir,mkdtemp,rm,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {afterEach,describe,expect,it} from 'vitest'
import {parseManifest,parseScope,type BrowserDescriptor} from './contract'
import {browserExtensionIdFromKey,browserPolicyDigest,stageBrowserPackage} from '../../main/browserExtensions/packages'
import {BrowserExtensionRegistry} from '../../main/browserExtensions/registry'

const game='https://fixture.example',scope=parseScope({origin:game,paths:['/*']})
const key=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({type:'spki',format:'der'}).toString('base64')
const manifest={manifest_version:3,name:'Fixture',version:'1.0.0',key,content_scripts:[{matches:[game+'/*'],js:['fixture.js']}]}
const disclosure={status:'identified' as const,transfers:[{endpoint:'https://metrics.example/report',categories:['synthetic counts']}]}
const bytes=Buffer.from(JSON.stringify({schemaVersion:1,files:[
  {path:'manifest.json',data:Buffer.from(JSON.stringify(manifest)).toString('base64')},
  {path:'fixture.js',data:Buffer.from('// fixture').toString('base64')}
]}))
const descriptor:BrowserDescriptor={id:browserExtensionIdFromKey(key),gameId:'fixture',scope,version:'1.0.0',engineMajor:45,
  digest:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,disclosure,
  policyDigest:browserPolicyDigest({id:browserExtensionIdFromKey(key),gameId:'fixture',scope,engineMajor:45,disclosure},parseManifest(JSON.stringify(manifest),scope))}
const A='f00dccc1-5f75-42c3-a947-0123456789a1',B='f00dccc1-5f75-42c3-a947-0123456789a2',C='f00dccc1-5f75-42c3-a947-0123456789a3'
const tab={id:'tab-1',baseUrl:game}
const account=(id:string)=>id===C?{account:{id,tabId:'tab-2',homeUrl:'https://other.example'},tab:{id:'tab-2',baseUrl:'https://other.example'}}:
  [A,B].includes(id)?{account:{id,tabId:tab.id,homeUrl:game},tab}:null
const roots:string[]=[]
afterEach(async()=>{for(const dir of roots.splice(0))await rm(dir,{recursive:true,force:true})})
async function fixture(){
  const root=await mkdtemp(join(tmpdir(),'be1-reg-'));roots.push(root)
  const packages=join(root,'packages');await mkdir(packages)
  await stageBrowserPackage(packages,bytes,descriptor)
  let reviewed=true
  const options={isReviewed:(d:BrowserDescriptor)=>reviewed&&JSON.stringify(d)===JSON.stringify(descriptor),getAccount:account}
  // Parsing normalizes descriptor field order, so compare trust-bound values canonically.
  options.isReviewed=(d)=>reviewed&&d.id===descriptor.id&&d.digest===descriptor.digest&&d.policyDigest===descriptor.policyDigest&&d.version===descriptor.version
  const open=()=>BrowserExtensionRegistry.open(root,options)
  return {root,packages,open,deny:()=>{reviewed=false}}
}
describe('separate atomic browser extension registry',()=>{
  it('keeps all accounts disabled by default, persists opt-in, global precedence and game scope',async()=>{
    const f=await fixture(),r=await f.open()
    await r.install(descriptor)
    expect(r.desired(descriptor.id,A,game+'/app')).toBeNull()
    await r.setGlobal(descriptor.id,true)
    expect(r.desired(descriptor.id,A,game+'/app')).toBeNull()
    await expect(r.setAccount(descriptor.id,C,true,descriptor.policyDigest)).rejects.toThrow()
    await expect(r.setAccount(descriptor.id,A,true,'f'.repeat(64))).rejects.toThrow()
    await r.setAccount(descriptor.id,A,true,descriptor.policyDigest)
    expect(r.desired(descriptor.id,A,game+'/app')?.digest).toBe(descriptor.digest)
    expect(r.desired(descriptor.id,B,game+'/app')).toBeNull()
    expect(r.desired(descriptor.id,A,'https://other.example/app')).toBeNull()
    const reopened=await f.open()
    expect(reopened.desired(descriptor.id,A,game+'/app')?.id).toBe(descriptor.id)
    await reopened.setGlobal(descriptor.id,false)
    expect(reopened.desired(descriptor.id,A,game+'/app')).toBeNull()
    await reopened.setGlobal(descriptor.id,true)
    expect(reopened.desired(descriptor.id,A,game+'/app')?.id).toBe(descriptor.id)
    f.deny()
    expect(reopened.desired(descriptor.id,A,game+'/app')).toBeNull()
  })
  it('invalidates eligibility synchronously on queued mutation, removes only selected grants',async()=>{
    const f=await fixture(),r=await f.open()
    await r.install(descriptor);await r.setGlobal(descriptor.id,true)
    await r.setAccount(descriptor.id,A,true,descriptor.policyDigest);await r.setAccount(descriptor.id,B,true,descriptor.policyDigest)
    const revision=r.revision, pending=r.revokeAccount(A)
    expect(r.revision).toBeGreaterThan(revision)
    expect(r.desired(descriptor.id,A,game)).toBeNull()
    expect(r.desiredPinned(descriptor,A,game)).toBeNull()
    expect(r.desiredPinned(descriptor,B,game)?.id).toBe(descriptor.id)
    expect(r.desired(descriptor.id,B,game)?.id).toBe(descriptor.id)
    await pending
    expect(r.desired(descriptor.id,B,game)?.id).toBe(descriptor.id)
    expect(r.desired(descriptor.id,A,game)).toBeNull()
    await r.revokeAll()
    expect(r.desired(descriptor.id,B,game)).toBeNull()
    await r.uninstall(descriptor.id)
    expect((await f.open()).snapshot().entries).toHaveLength(0)
    expect(await readFile(join(f.packages,descriptor.digest,'files','fixture.js'),'utf8')).toBe('// fixture')
  })
  it('fails closed on malformed state or unfinished mutation marker, preserving evidence',async()=>{
    const f=await fixture(),r=await f.open()
    await r.install(descriptor);await r.setGlobal(descriptor.id,true);await r.setAccount(descriptor.id,A,true,descriptor.policyDigest)
    const before=await readFile(join(f.root,'registry.json'))
    await writeFile(join(f.root,'mutation.pending'),'unfinished')
    const blocked=await f.open()
    expect(blocked.snapshot().blocked).toBe(true)
    expect(blocked.desired(descriptor.id,A,game)).toBeNull()
    await expect(blocked.setGlobal(descriptor.id,true)).rejects.toThrow()
    expect(await readFile(join(f.root,'registry.json'))).toEqual(before)
    await rm(join(f.root,'mutation.pending'))
    await writeFile(join(f.root,'registry.json'),'{"format":1,"format":1,"entries":[]}')
    expect((await f.open()).snapshot().blocked).toBe(true)
  })
  it('does not accept unreviewed or tampered package installation',async()=>{
    const f=await fixture(),r=await f.open()
    await writeFile(join(f.packages,descriptor.digest,'files','fixture.js'),'tampered')
    await expect(r.install(descriptor)).rejects.toThrow()
    expect(r.snapshot().entries).toHaveLength(0)
    f.deny()
    await expect(r.install(descriptor)).rejects.toThrow()
  })
})
