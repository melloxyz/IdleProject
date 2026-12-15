import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ExtensionRegistry, REGISTRY_FILE } from '../../main/extensions/registry'
import { inspectLocalPackage, PACKAGE_MAX_BYTES } from '../../main/extensions/localPackage'

const accountA = randomUUID(), accountB = randomUUID()
const origin = 'https://example.test'
const accounts = new Map<string, string>([[accountA, origin], [accountB, origin]])
const resolve = (id: string) => accounts.get(id)
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
function fixture(version = '1.0.0', permissions = ['panel.render'], id = 'example.reader') {
  const data = Buffer.from('{"title":"Example"}')
  const manifest = Buffer.from(JSON.stringify({
    schemaVersion: 1, id, version, engine: '>=0.4.0 <0.6.0',
    name: { en: 'Example' }, description: { en: 'Synthetic' },
    scope: { kind: 'game', origins: [origin] }, permissions,
    files: [{ path: 'panel.json', size: data.length, sha256: sha(data) }]
  }))
  return JSON.stringify({ format: 1, entries: [
    { path: 'manifest.json', base64: manifest.toString('base64') },
    { path: 'panel.json', base64: data.toString('base64') }
  ] })
}
let root: string, file: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'idleproject-ee2-'))
  file = join(root, 'local.idleext')
  accounts.set(accountA, origin)
  accounts.set(accountB, origin)
  await writeFile(file, fixture())
})
afterEach(async () => { await rm(root, { recursive: true, force: true }) })
const open = () => ExtensionRegistry.open(root, '0.4.1', resolve)
async function install(registry: ExtensionRegistry, content?: string) {
  if (content !== undefined) await writeFile(file, content)
  const review = await registry.review(file)
  await registry.install(file, { digest: review.digest, previousDigest: review.previousDigest })
  expect(registry.supportPublicExtensions()).toEqual([])
  return review
}

describe('EE2 local envelope', () => {
  it('inspects exact bounded bytes and rejects tampering and unrecognized archives', async () => {
    const p = await inspectLocalPackage(file, '0.4.1')
    expect(p.manifest.id).toBe('example.reader')
    expect(p.digest).toBe(sha(Buffer.from(fixture())))
    for (const content of ['PK fake zip', '{"format":2,"entries":[]}', '{"format":1,"format":1,"entries":[]}', 'x'.repeat(PACKAGE_MAX_BYTES + 1)]) {
      await writeFile(file, content)
      await expect(inspectLocalPackage(file, '0.4.1')).rejects.toThrow()
    }
  })
  it('rejects inventory traversal, noncanonical base64 and extra metadata', async () => {
    const base = JSON.parse(fixture())
    for (const content of [
      { ...base, entries: [...base.entries, { path: '../x.json', base64: 'e30=' }] },
      { ...base, entries: [{ ...base.entries[0], base64: base.entries[0].base64 + '\n' }, base.entries[1]] },
      { ...base, extra: true }
    ]) {
      await writeFile(file, JSON.stringify(content))
      await expect(inspectLocalPackage(file, '0.4.1')).rejects.toThrow()
    }
  })
  it('rejects directories and symlinks', async () => {
    await expect(inspectLocalPackage(root, '0.4.1')).rejects.toThrow()
    // File symlinks on Windows may require developer mode or elevated privileges.
    if (process.platform !== 'win32') {
      const link = join(root, 'link.idleext')
      await symlink(file, link)
      await expect(inspectLocalPackage(link, '0.4.1')).rejects.toThrow()
    }
  })
})
describe('EE6 immutable panel cache', () => {
  it('reuses verified panel projection only for the same immutable package and refreshes on update', async () => {
    const pack=(version:string,title:string)=>{
      const raw=JSON.parse(fixture(version))
      const data=Buffer.from(JSON.stringify({title,text:'Static example'}))
      const m=JSON.parse(Buffer.from(raw.entries[0].base64,'base64').toString())
      m.files[0]={path:'panel.json',size:data.length,sha256:sha(data)}
      raw.entries[0].base64=Buffer.from(JSON.stringify(m)).toString('base64')
      raw.entries[1].base64=data.toString('base64')
      return JSON.stringify(raw)
    }
    const r=await open(), a=await install(r,pack('1.0.0','First'))
    const panel=r.panel(a.manifest.id,a.digest)
    expect(panel).toEqual({title:'First',text:'Static example'})
    expect(r.panel(a.manifest.id,a.digest)).toBe(panel)
    await r.enable(a.manifest.id,accountA,origin,['panel.render'],a.digest)
    expect(r.panel(a.manifest.id,a.digest)).toBe(panel)
    const b=await install(r,pack('1.1.0','Updated'))
    expect(()=>r.panel(a.manifest.id,a.digest)).toThrow()
    expect(r.panel(b.manifest.id,b.digest)?.title).toBe('Updated')
    expect(r.panel(b.manifest.id,b.digest)).not.toBe(panel)
  })
})

describe('EE2 registry', () => {
  it('requires reviewed exact bytes, installs disabled and persists separately from workspace', async () => {
    const r = await open()
    const review = await r.review(file)
    expect(review.previousDigest).toBeNull()
    expect(review.provenance).toBe('local-unverified')
    await expect(r.install(file, { digest: '0'.repeat(64), previousDigest: null })).rejects.toThrow()
    expect(r.list()).toEqual([])
    await r.install(file, { digest: review.digest, previousDigest: null })
    expect(r.list()[0].consents).toEqual([])
    expect((await open()).list()).toEqual(r.list())
    expect(await readFile(join(root, REGISTRY_FILE), 'utf8')).toContain('example.reader')
  })
  it('rejects changed bytes after review and duplicate or downgraded identity', async () => {
    const r = await open()
    const review = await r.review(file)
    await writeFile(file, fixture('1.0.1'))
    await expect(r.install(file, { digest: review.digest, previousDigest: null })).rejects.toThrow()
    await install(r)
    await writeFile(file, fixture('1.0.1'))
    await expect(r.review(file)).rejects.toThrow()
    await writeFile(file, fixture('1.0.0'))
    await expect(r.review(file)).rejects.toThrow()
  })
  it('isolates consents by account and exact current origin, requires requested permission subset', async () => {
    const r = await open(), p = await install(r)
    await expect(r.enable(p.manifest.id, accountA, origin, ['storage.local'], p.digest)).rejects.toThrow()
    await expect(r.enable(p.manifest.id, randomUUID(), origin, ['panel.render'], p.digest)).rejects.toThrow()
    await r.enable(p.manifest.id, accountA, origin, ['panel.render'], p.digest)
    expect(r.consent(p.manifest.id, accountA)?.permissions).toEqual(['panel.render'])
    expect(r.consent(p.manifest.id, accountB)).toBeNull()
    expect((await open()).consent(p.manifest.id, accountA)?.permissions).toEqual(['panel.render'])
    accounts.set(accountA, 'https://other.test')
    expect(r.consent(p.manifest.id, accountA)).toBeNull()
    await r.revokeAccount(accountA)
    expect(r.list()[0].consents).toEqual([])
  })
  it('updates only with explicit prior digest, reports new permissions and clears all prior consent', async () => {
    const r = await open(), p = await install(r)
    await r.enable(p.manifest.id, accountA, origin, ['panel.render'], p.digest)
    await writeFile(file, fixture('1.1.0', ['panel.render', 'game.state.read']))
    const next = await r.review(file)
    expect(next.addedPermissions).toEqual(['game.state.read'])
    await expect(r.install(file, { digest: next.digest, previousDigest: null })).rejects.toThrow()
    await r.install(file, { digest: next.digest, previousDigest: next.previousDigest })
    expect(r.consent(p.manifest.id, accountA)).toBeNull()
    await expect(r.enable(p.manifest.id, accountA, origin, ['panel.render'], p.digest)).rejects.toThrow()
    expect((await open()).list()[0].manifest.version).toBe('1.1.0')
  })
  it('serializes concurrent operations and removes data on uninstall', async () => {
    const r = await open(), p = await install(r)
    await Promise.all([r.enable(p.manifest.id, accountA, origin, ['panel.render'], p.digest),
      r.enable(p.manifest.id, accountB, origin, [], p.digest)])
    expect(r.list()[0].consents).toHaveLength(2)
    await r.disable(p.manifest.id, accountA)
    expect(r.consent(p.manifest.id, accountA)).toBeNull()
    expect(r.consent(p.manifest.id, accountB)).not.toBeNull()
    await r.uninstall(p.manifest.id, p.digest)
    expect((await open()).list()).toEqual([])
    expect(await readFile(join(root, REGISTRY_FILE), 'utf8')).not.toContain(p.digest)
  })
  it('rolls back in-memory state on atomic write failure without discarding previous data', async () => {
    const r = await open(), p = await install(r)
    const path = join(root, REGISTRY_FILE)
    const original = await readFile(path)
    await rm(path)
    await mkdir(path)
    await expect(r.disable(p.manifest.id, accountA)).rejects.toThrow()
    expect(r.list()[0].digest).toBe(p.digest)
    await rm(path, { recursive: true })
    await writeFile(path, original)
    expect((await open()).list()).toEqual(r.list())
  })
  it('fails closed on corrupt or future registry instead of resetting permissions', async () => {
    const r = await open()
    await install(r)
    const path = join(root, REGISTRY_FILE)
    for (const raw of ['{"format":2}', '{"format":1,"payload":"bad","sha256":"bad"}']) {
      await writeFile(path, raw)
      await expect(open()).rejects.toThrow()
      expect(await readFile(path, 'utf8')).toBe(raw)
    }
  })
  it('retains incompatible installed packages but never returns their consent', async () => {
    const r = await open(), p = await install(r)
    await r.enable(p.manifest.id, accountA, origin, ['panel.render'], p.digest)
    const incompatible = await ExtensionRegistry.open(root, '0.6.0', resolve)
    expect(incompatible.list()[0].compatible).toBe(false)
    expect(incompatible.consent(p.manifest.id, accountA)).toBeNull()
  })
})

describe('EE4 registry authority', () => {
  it('invalidates authority synchronously, including failed changes, and rotates revision', async () => {
    const r = await open(), p = await install(r)
    await r.enable(p.manifest.id, accountA, origin, ['panel.render'], p.digest)
    const before = r.authority(p.manifest.id, accountA)!
    expect(before.permissions).toEqual(['panel.render'])
    const failure = r.enable(p.manifest.id, accountA, origin, ['storage.local'], p.digest)
    expect(r.authority(p.manifest.id, accountA)).toBeNull()
    await expect(failure).rejects.toThrow()
    expect(r.authority(p.manifest.id, accountA)?.revision).toBeGreaterThan(before.revision)
    const disable = r.disable(p.manifest.id, accountA)
    expect(r.authority(p.manifest.id, accountA)).toBeNull()
    await disable
    expect(r.authority(p.manifest.id, accountA)).toBeNull()
  })
})

describe('EE2 additional trust and lifecycle boundaries', () => {
  it('requires exact reviewed version even for a stale or omitted consent digest', async () => {
    const r = await open(), p = await install(r)
    await expect(r.enable(p.manifest.id, accountA, origin, [], undefined as unknown as string)).rejects.toThrow()
    await expect(r.uninstall(p.manifest.id, undefined as unknown as string)).rejects.toThrow()
    expect(r.list()).toHaveLength(1)
  })
  it('keeps multiple extensions and revokes all independently persisted account preferences', async () => {
    const r = await open(), a = await install(r)
    const b = await install(r, fixture('1.0.0', ['panel.render'], 'other.reader'))
    await r.enable(a.manifest.id, accountA, origin, ['panel.render'], a.digest)
    await r.enable(b.manifest.id, accountA, origin, ['panel.render'], b.digest)
    await r.enable(b.manifest.id, accountB, origin, ['panel.render'], b.digest)
    await r.uninstall(a.manifest.id, a.digest)
    expect(r.consent(b.manifest.id, accountA)).not.toBeNull()
    await r.revokeAll()
    expect((await open()).list()[0].consents).toEqual([])
  })
  it('prevents concurrent stale replacement and enforces the registry cap', async () => {
    const r = await open()
    const review = await r.review(file)
    const approval = { digest: review.digest, previousDigest: review.previousDigest }
    const results = await Promise.allSettled([r.install(file, approval), r.install(file, approval)])
    expect(results.map(x => x.status)).toEqual(['fulfilled', 'rejected'])
    for (let i = 1; i < 16; i++) await install(r, fixture('1.0.0', [], 'example.reader' + i))
    await expect(install(r, fixture('1.0.0', [], 'example.extra'))).rejects.toThrow()
    expect((await open()).list()).toHaveLength(16)
  })
})


describe('published profile legacy revocations',()=>{
  const journal='extensions.revocations.json'
  async function seed(){
    const r=await open(), review=await install(r)
    for(const account of [accountA,accountB])await r.enable('example.reader',account,origin,['panel.render'],review.digest)
    return review
  }
  function wire(records:unknown){
    const payload=JSON.stringify(records)
    return JSON.stringify({format:1,payload,sha256:sha(Buffer.from(payload))})
  }
  it('replays prior revocation once and preserves other consent',async()=>{
    const review=await seed()
    await writeFile(join(root,journal),wire([{id:'example.reader',accountId:accountA}]))
    const r=await open()
    expect(r.consent('example.reader',accountA)).toBeNull()
    expect(r.consent('example.reader',accountB)).not.toBeNull()
    await expect(readFile(join(root,journal))).rejects.toThrow()
    await r.enable('example.reader',accountA,origin,['panel.render'],review.digest)
    expect((await open()).consent('example.reader',accountA)).not.toBeNull()
  })
  it('rejects invalid legacy records without changing registry or journal',async()=>{
    await seed()
    const before=await readFile(join(root,REGISTRY_FILE))
    for(const records of [[],[{id:'example.reader',accountId:accountA},{id:'example.reader',accountId:accountA}],[{id:'../reader',accountId:accountA}]]){
      const value=wire(records)
      await writeFile(join(root,journal),value)
      await expect(open()).rejects.toThrow()
      expect(await readFile(join(root,REGISTRY_FILE))).toEqual(before)
      expect(await readFile(join(root,journal),'utf8')).toBe(value)
    }
  })
})
