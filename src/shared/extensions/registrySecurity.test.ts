import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, writeFile, rm, mkdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readdirSync, readFileSync } from 'node:fs'
import { atomicWrite } from '../workspaceStore'
import { ExtensionRegistry, REGISTRY_FILE } from '../../main/extensions/registry'
import { inspectPackageText } from '../../main/extensions/localPackage'

const control = vi.hoisted(() => ({ beforeWrite: undefined as ((path: string) => Promise<void>) | undefined, removeFault: undefined as string|undefined }))
vi.mock('node:fs/promises',async importOriginal=>{
  const actual=await importOriginal<typeof import('node:fs/promises')>()
  return {...actual,rm:async(...args:Parameters<typeof actual.rm>)=>{
    if(args[0]===control.removeFault)throw Error('synthetic journal cleanup failure')
    return actual.rm(...args)
  }}
})
vi.mock('../workspaceStore', async importOriginal => {
  const actual = await importOriginal<typeof import('../workspaceStore')>()
  return { ...actual, atomicWrite: async (...args: Parameters<typeof actual.atomicWrite>) => {
    await control.beforeWrite?.(args[0])
    return actual.atomicWrite(...args)
  } }
})

const accountA = randomUUID(), accountB = randomUUID(), origin = 'https://example.invalid'
const id = 'example.reader'
function packageText(version = '1.0.0') {
  const data = Buffer.from('{"title":"Fixture","text":"Synthetic"}')
  const manifest = { schemaVersion:1, id, version, engine:'>=0.4.0 <1.0.0',
    name:{en:'Fixture'}, description:{en:'Synthetic'}, scope:{kind:'game',origins:[origin]},
    permissions:['panel.render'], files:[{path:'panel.json',size:data.length,sha256:createHash('sha256').update(data).digest('hex')}] }
  return JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(manifest)).toString('base64')},
    {path:'panel.json',base64:data.toString('base64')}]})
}
let root: string, file: string
beforeEach(async () => {
  root=await mkdtemp(join(tmpdir(),'ip-as3-registry-'))
  file=join(root,'fixture.idleext')
  await writeFile(file,packageText())
})
afterEach(async () => { control.beforeWrite=undefined; control.removeFault=undefined; await rm(root,{recursive:true,force:true}) })
const open=()=>ExtensionRegistry.open(root,'0.4.33',()=>origin,()=>true)
async function setup(){
  const registry=await open(), review=await registry.review(file)
  await registry.install(file,review)
  for(const account of [accountA,accountB])await registry.enable(id,account,origin,['panel.render'],review.digest)
  return {registry,review}
}

describe('AS3 registry security',()=>{
  it('keeps a failed explicit revoke denied in memory and preserves unrelated consent',async()=>{
    const {registry}=await setup()
    const previous=await readFile(join(root,REGISTRY_FILE))
    control.beforeWrite=async()=>{throw Error('synthetic write failure')}
    const revoke=registry.disable(id,accountA)
    expect(registry.authority(id,accountA)).toBeNull()
    await expect(revoke).rejects.toThrow('synthetic write failure')
    expect(registry.authority(id,accountA)).toBeNull()
    expect(registry.consent(id,accountA)).toBeNull()
    expect(registry.authority(id,accountB)).not.toBeNull()
    expect(await readFile(join(root,REGISTRY_FILE))).toEqual(previous)
    control.beforeWrite=undefined
    await registry.disable(id,accountA)
    const reopened=await open()
    expect(reopened.authority(id,accountA)).toBeNull()
    expect(reopened.authority(id,accountB)).not.toBeNull()
  })
  it('rejects a marketplace update when confirmation expires during persistence preparation',async()=>{
    const {registry,review}=await setup(), next=inspectPackageText(packageText('1.1.0'))
    const previous=await readFile(join(root,REGISTRY_FILE))
    let active=true
    control.beforeWrite=async()=>{active=false}
    await expect(registry.installMarketplace(next,{digest:next.digest,previousDigest:review.digest},'marketplace-community',()=>active)).rejects.toThrow('stale authorization')
    expect(registry.list()[0].digest).toBe(review.digest)
    expect(registry.authority(id,accountA)).not.toBeNull()
    expect(await readFile(join(root,REGISTRY_FILE))).toEqual(previous)
    control.beforeWrite=undefined
    const reopened=await open()
    expect(reopened.list()[0].digest).toBe(review.digest)
    expect(reopened.authority(id,accountA)).not.toBeNull()
  })
  it('rejects a new consent when origin changes before atomic replacement',async()=>{
    let current=origin
    const registry=await ExtensionRegistry.open(root,'0.4.33',()=>current,()=>true), review=await registry.review(file)
    await registry.install(file,review)
    control.beforeWrite=async()=>{current='https://elsewhere.invalid'}
    await expect(registry.enable(id,accountA,origin,['panel.render'],review.digest)).rejects.toThrow('stale authorization')
    current=origin
    expect(registry.authority(id,accountA)).toBeNull()
    expect((await open()).authority(id,accountA)).toBeNull()
  })
})

describe('AS3 final authorization and retry',()=>{
  it('keeps failed account-wide revocation denied and persists it on the next valid change',async()=>{
    const {registry,review}=await setup()
    control.beforeWrite=async()=>{throw Error('synthetic write failure')}
    await expect(registry.revokeAccount(accountA)).rejects.toThrow()
    expect(registry.hasUnpersistedRevocations).toBe(true)
    expect(registry.authority(id,accountA)).toBeNull()
    expect(registry.authority(id,accountB)).not.toBeNull()
    control.beforeWrite=undefined
    await registry.enable(id,accountB,origin,['panel.render'],review.digest)
    expect(registry.hasUnpersistedRevocations).toBe(false)
    expect((await open()).authority(id,accountA)).toBeNull()
    expect((await open()).authority(id,accountB)).not.toBeNull()
  })
  it('fails closed after a failed revoke-all and permits fresh explicit consent after recovery',async()=>{
    const {registry,review}=await setup()
    control.beforeWrite=async()=>{throw Error('synthetic write failure')}
    await expect(registry.revokeAll()).rejects.toThrow()
    expect(registry.hasUnpersistedRevocations).toBe(true)
    for(const account of [accountA,accountB])expect(registry.authority(id,account)).toBeNull()
    control.beforeWrite=undefined
    await registry.revokeAll()
    expect((await open()).list()[0].consents).toEqual([])
    await registry.enable(id,accountB,origin,['panel.render'],review.digest)
    expect((await open()).authority(id,accountB)).not.toBeNull()
    expect((await open()).authority(id,accountA)).toBeNull()
  })
  it('refuses cancelled local confirmation even when reviewed bytes are unchanged',async()=>{
    const {registry,review}=await setup()
    await writeFile(file,packageText('1.1.0'))
    const next=await registry.review(file)
    let active=true
    control.beforeWrite=async()=>{active=false}
    await expect(registry.install(file,next,()=>active)).rejects.toThrow('stale authorization')
    expect((await open()).list()[0].digest).toBe(review.digest)
    expect(registry.authority(id,accountA)).not.toBeNull()
  })
  it('refuses a cancelled consent or removal confirmation at the replacement boundary',async()=>{
    const {registry,review}=await setup()
    const newAccount=randomUUID()
    let active=true
    control.beforeWrite=async()=>{active=false}
    await expect(registry.enable(id,newAccount,origin,['panel.render'],review.digest,()=>active)).rejects.toThrow('stale authorization')
    expect((await open()).authority(id,newAccount)).toBeNull()
    active=true
    await expect(registry.uninstall(id,review.digest,()=>active)).rejects.toThrow('stale authorization')
    expect((await open()).list()[0].digest).toBe(review.digest)
    expect(registry.authority(id,accountA)).not.toBeNull()
  })
})

describe('AS3 atomic replacement boundary',()=>{
  it('runs the final guard with staged bytes present and cleans the stage on rejection',async()=>{
    const target=join(root,'guard-fixture.json')
    await writeFile(target,'original')
    let checked=false
    await expect(atomicWrite(target,'candidate',()=>{
      const staged=readdirSync(root).filter(n=>n.startsWith('guard-fixture.json.')&&n.endsWith('.tmp'))
      expect(staged).toHaveLength(1)
      expect(readFileSync(join(root,staged[0]),'utf8')).toBe('candidate')
      expect(readFileSync(target,'utf8')).toBe('original')
      checked=true
      throw Error('stale authorization')
    })).rejects.toThrow('stale authorization')
    expect(checked).toBe(true)
    expect(await readFile(target,'utf8')).toBe('original')
    expect(readdirSync(root).filter(n=>n.endsWith('.tmp'))).toEqual([])
    await atomicWrite(target,'candidate',()=>undefined)
    expect(await readFile(target,'utf8')).toBe('candidate')
  })
})

const journalFile='extensions.revocations.json'
describe('AS3 durable revocation intent',()=>{
  it('recovers a journaled disable after registry replacement fails, preserving neighbor',async()=>{
    const {registry,review}=await setup()
    const path=join(root,REGISTRY_FILE), original=await readFile(path)
    control.beforeWrite=async target=>{if(target===path)throw Error('registry unavailable')}
    await expect(registry.disable(id,accountA)).rejects.toThrow('registry unavailable')
    expect(await readFile(path)).toEqual(original)
    expect(registry.authority(id,accountA)).toBeNull()
    const journal=await readFile(join(root,journalFile),'utf8')
    expect(journal).toContain(accountA)
    expect(journal).not.toContain(accountB)
    await expect(open()).rejects.toThrow('registry unavailable')
    control.beforeWrite=undefined
    const recovered=await open()
    expect(recovered.authority(id,accountA)).toBeNull()
    expect(recovered.authority(id,accountB)).not.toBeNull()
    await recovered.enable(id,accountA,origin,['panel.render'],review.digest)
    expect((await open()).authority(id,accountA)).not.toBeNull()
  })
  it('accumulates failed restrictive changes and replays both without restoring grants',async()=>{
    const {registry}=await setup()
    control.beforeWrite=async target=>{if(target===join(root,REGISTRY_FILE))throw Error('registry unavailable')}
    await expect(registry.disable(id,accountA)).rejects.toThrow()
    await expect(registry.revokeAccount(accountB)).rejects.toThrow()
    control.beforeWrite=undefined
    const recovered=await open()
    expect(recovered.list()[0].consents).toEqual([])
    expect((await open()).list()[0].consents).toEqual([])
  })
  it('fails closed on malformed journal instead of falling back to prior authority',async()=>{
    await setup()
    const path=join(root,journalFile)
    for(const raw of ['{"format":2}', '{"format":1,"payload":"[]","sha256":"bad"}','x'.repeat(65537)]){
      await writeFile(path,raw)
      await expect(open()).rejects.toThrow()
      expect(await readFile(path,'utf8')).toBe(raw)
    }
  })
  it('blocks new grants while a pending restriction cannot be persisted',async()=>{
    const {registry,review}=await setup()
    control.beforeWrite=async target=>{if(target===join(root,REGISTRY_FILE))throw Error('registry unavailable')}
    await expect(registry.disable(id,accountA)).rejects.toThrow()
    await expect(registry.enable(id,accountA,origin,['panel.render'],review.digest)).rejects.toThrow()
    expect(registry.authority(id,accountA)).toBeNull()
    control.beforeWrite=undefined
    expect((await open()).authority(id,accountA)).toBeNull()
  })
})

describe('AS3 journal recovery boundaries',()=>{
  it('replays a leftover journal after the registry commit idempotently, then allows new explicit consent',async()=>{
    const {registry,review}=await setup()
    let journal:Buffer|undefined
    control.beforeWrite=async target=>{if(target===join(root,REGISTRY_FILE))journal=await readFile(join(root,journalFile))}
    await registry.disable(id,accountA)
    expect(journal).toBeDefined()
    await expect(readFile(join(root,journalFile))).rejects.toThrow()
    await writeFile(join(root,journalFile),journal!)
    control.beforeWrite=undefined
    const recovered=await open()
    expect(recovered.authority(id,accountA)).toBeNull()
    expect(recovered.authority(id,accountB)).not.toBeNull()
    await expect(readFile(join(root,journalFile))).rejects.toThrow()
    await recovered.enable(id,accountA,origin,['panel.render'],review.digest)
    expect((await open()).authority(id,accountA)).not.toBeNull()
  })
  it('rejects valid-checksum malformed or oversized intent lists and preserves the original registry',async()=>{
    await setup()
    const path=join(root,REGISTRY_FILE), original=await readFile(path)
    const item={id,accountId:accountA}
    for(const list of [[],[item,item],[{...item,extra:true}],[{...item,id:'../reader'}],[{...item,accountId:'bad'}],
      Array.from({length:257},()=>({id,accountId:randomUUID()}))]){
      const payload=JSON.stringify(list), wire=JSON.stringify({format:1,payload,sha256:createHash('sha256').update(payload).digest('hex')})
      await writeFile(join(root,journalFile),wire)
      await expect(open()).rejects.toThrow()
      expect(await readFile(path)).toEqual(original)
      expect(await readFile(join(root,journalFile),'utf8')).toBe(wire)
    }
  })
  it('does not claim persistence when journal storage itself fails; retry records the denial',async()=>{
    const {registry}=await setup()
    control.beforeWrite=async target=>{if(target===join(root,journalFile))throw Error('journal unavailable')}
    await expect(registry.disable(id,accountA)).rejects.toThrow('journal unavailable')
    expect(registry.hasUnpersistedRevocations).toBe(true)
    expect(registry.authority(id,accountA)).toBeNull()
    expect(registry.authority(id,accountB)).not.toBeNull()
    await expect(readFile(join(root,journalFile))).rejects.toThrow()
    // A fully unsuccessful durable write cannot survive process loss.
    expect((await open()).authority(id,accountA)).not.toBeNull()
    control.beforeWrite=undefined
    await registry.disable(id,accountA)
    expect((await open()).authority(id,accountA)).toBeNull()
  })
  it('preserves legacy registry bytes when no journal exists and opens without any new write',async()=>{
    await setup()
    const path=join(root,REGISTRY_FILE), before=await readFile(path)
    control.beforeWrite=async()=>{throw Error('unexpected migration write')}
    const reopened=await open()
    expect(reopened.authority(id,accountA)).not.toBeNull()
    expect(await readFile(path)).toEqual(before)
    await expect(readFile(join(root,journalFile))).rejects.toThrow()
  })
})

describe('AS3 remaining journal boundaries',()=>{
  it('retains the journal when cleanup fails after registry commit and refuses new grants until recovery',async()=>{
    const {registry,review}=await setup()
    control.removeFault=join(root,journalFile)
    await expect(registry.disable(id,accountA)).rejects.toThrow('synthetic journal cleanup failure')
    expect(registry.hasUnpersistedRevocations).toBe(true)
    expect(registry.authority(id,accountA)).toBeNull()
    expect(registry.authority(id,accountB)).not.toBeNull()
    await expect(registry.enable(id,accountA,origin,['panel.render'],review.digest)).rejects.toThrow()
    await expect(open()).rejects.toThrow()
    control.removeFault=undefined
    const recovered=await open()
    expect(recovered.authority(id,accountA)).toBeNull()
    expect(recovered.authority(id,accountB)).not.toBeNull()
    await expect(readFile(join(root,journalFile))).rejects.toThrow()
  })
  it('supports exactly 256 pending grants and refuses malformed filesystem entries',async()=>{
    const {registry}=await setup()
    const path=join(root,REGISTRY_FILE), wire=JSON.parse(await readFile(path,'utf8'))
    const entries=JSON.parse(wire.payload)
    const accounts=Array.from({length:256},()=>randomUUID())
    entries[0].consents=accounts.map(accountId=>({accountId,origin,permissions:['panel.render']}))
    const payload=JSON.stringify(entries)
    await writeFile(path,JSON.stringify({format:1,payload,sha256:createHash('sha256').update(payload).digest('hex')}))
    const full=await open()
    expect(full.list()[0].consents).toHaveLength(256)
    control.beforeWrite=async target=>{if(target===path)throw Error('registry unavailable')}
    await expect(full.revokeAll()).rejects.toThrow('registry unavailable')
    const journal=JSON.parse(await readFile(join(root,journalFile),'utf8'))
    expect(JSON.parse(journal.payload)).toHaveLength(256)
    control.beforeWrite=undefined
    expect((await open()).list()[0].consents).toEqual([])
    expect(registry.list()[0].consents).toHaveLength(2)
    await mkdir(join(root,journalFile))
    await expect(open()).rejects.toThrow()
    await rm(join(root,journalFile),{recursive:true})
    if(process.platform!=='win32'){
      await symlink(path,join(root,journalFile))
      await expect(open()).rejects.toThrow()
    }
  })
  it('preserves an installed package and consent if its confirmed uninstall fails to commit',async()=>{
    const {registry,review}=await setup()
    const path=join(root,REGISTRY_FILE), original=await readFile(path)
    control.beforeWrite=async target=>{if(target===path)throw Error('registry unavailable')}
    await expect(registry.uninstall(id,review.digest)).rejects.toThrow('registry unavailable')
    expect(registry.list()[0].digest).toBe(review.digest)
    expect(registry.authority(id,accountA)).not.toBeNull()
    expect(await readFile(path)).toEqual(original)
    control.beforeWrite=undefined
    await registry.uninstall(id,review.digest)
    expect((await open()).list()).toEqual([])
  })
})
