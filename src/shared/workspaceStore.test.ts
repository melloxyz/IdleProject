import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, writeFile, rm, readdir, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WorkspaceStore, STORE_FILE, BACKUP_FILE, atomicWrite, type WorkspaceCrypto } from './workspaceStore'
import { emptySnapshot } from './workspace'

let dir: string
let available: boolean
const codec: WorkspaceCrypto = {
  available: async () => available,
  encrypt: async text => Buffer.from('test:' + text),
  decrypt: async bytes => {
    const text = bytes.toString()
    if (!text.startsWith('test:')) throw new Error('wrong key')
    return text.slice(5)
  }
}
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'idle-store-test-')); available = true })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })
const light = () => ({ ...emptySnapshot(), theme: 'light' as const })

describe('atomic workspace store', () => {
  it('recovers a zero-byte legacy file in an unused profile without deleting it', async () => {
    await writeFile(join(dir, 'workspace.enc'), Buffer.alloc(0))
    const store = new WorkspaceStore(dir, codec)
    const loaded = await store.load()
    expect(loaded.source).toBe('legacy-empty')
    expect(loaded.snapshot).toEqual(emptySnapshot())
    await store.save(loaded.snapshot)
    expect((await readFile(join(dir, 'workspace.enc'))).length).toBe(0)
    expect((await new WorkspaceStore(dir, codec).load()).source).toBe('primary')
  })
  it('does not reset an empty legacy file when account partitions exist', async () => {
    await writeFile(join(dir, 'workspace.enc'), Buffer.alloc(0))
    await mkdir(join(dir, 'Partitions', 'account-a'), { recursive: true })
    await expect(new WorkspaceStore(dir, codec).load()).rejects.toThrow()
  })
  it('does not silently fall back to plaintext beside an empty encrypted legacy file', async () => {
    await writeFile(join(dir, 'workspace.enc'), Buffer.alloc(0))
    await writeFile(join(dir, 'workspace.json'), JSON.stringify(light()))
    await expect(new WorkspaceStore(dir, codec).load()).rejects.toThrow()
  })
  it('does not accept an empty canonical store as a fresh profile', async () => {
    await writeFile(join(dir, STORE_FILE), Buffer.alloc(0))
    await expect(new WorkspaceStore(dir, codec).load()).rejects.toThrow()
  })
  it('rejects empty ciphertext from an encryption provider before replacing the store', async () => {
    const store = new WorkspaceStore(dir, { ...codec, encrypt: async () => Buffer.alloc(0) })
    await store.load()
    await expect(store.save(light())).rejects.toThrow()
    expect((await readdir(dir)).includes(STORE_FILE)).toBe(false)
  })
  it('starts empty only if no workspace files exist', async () => {
    expect((await new WorkspaceStore(dir, codec).load()).source).toBe('new')
  })
  it('serializes saves and captures the previous valid version in backup', async () => {
    const store = new WorkspaceStore(dir, codec)
    await store.load()
    await Promise.all([store.save(emptySnapshot()), store.save(light())])
    expect((await new WorkspaceStore(dir, codec).load()).snapshot.theme).toBe('light')
    const envelope = JSON.parse(await readFile(join(dir, BACKUP_FILE), 'utf8'))
    const decoded = await codec.decrypt(Buffer.from(envelope.payload, 'base64'))
    expect(JSON.parse(typeof decoded === 'string' ? decoded : decoded.text).theme).toBe('dark')
    expect((await readdir(dir)).some(name => name.endsWith('.tmp'))).toBe(false)
  })
  it('recovers a corrupt primary without replacing the good backup with garbage', async () => {
    const store = new WorkspaceStore(dir, codec)
    await store.load()
    await store.save(emptySnapshot())
    await store.save(light())
    await writeFile(join(dir, STORE_FILE), 'corrupt')
    const recovered = new WorkspaceStore(dir, codec)
    expect((await recovered.load()).source).toBe('backup')
    await recovered.save(light())
    expect(JSON.parse(await readFile(join(dir, BACKUP_FILE), 'utf8')).format).toBe(1)
    expect((await readdir(dir)).some(name => name.startsWith('workspace.corrupt-'))).toBe(true)
    expect((await new WorkspaceStore(dir, codec).load()).snapshot.theme).toBe('light')
  })
  it('fails closed when primary and backup are unreadable', async () => {
    await writeFile(join(dir, STORE_FILE), 'bad')
    await writeFile(join(dir, BACKUP_FILE), 'bad2')
    const store = new WorkspaceStore(dir, codec)
    await expect(store.load()).rejects.toThrow()
    await expect(store.save(light())).rejects.toThrow()
    expect(await readFile(join(dir, STORE_FILE), 'utf8')).toBe('bad')
  })
  it('migrates legacy encrypted data without deleting legacy files', async () => {
    await writeFile(join(dir, 'workspace.enc'), await codec.encrypt(JSON.stringify(light())))
    const store = new WorkspaceStore(dir, codec)
    expect((await store.load()).source).toBe('legacy-encrypted')
    await store.save(light())
    expect((await new WorkspaceStore(dir, codec).load()).source).toBe('primary')
    expect(await readFile(join(dir, 'workspace.enc'), 'utf8')).toContain('test:')
  })
  it('does not fall back from an unreadable encrypted legacy file to stale plaintext', async () => {
    await writeFile(join(dir, 'workspace.enc'), 'wrong-key')
    await writeFile(join(dir, 'workspace.json'), JSON.stringify(light()))
    await expect(new WorkspaceStore(dir, codec).load()).rejects.toThrow()
  })
  it('does not downgrade encrypted canonical data if encryption becomes unavailable', async () => {
    const store = new WorkspaceStore(dir, codec)
    await store.load()
    await store.save(light())
    available = false
    await expect(store.save(emptySnapshot())).rejects.toThrow()
    await expect(new WorkspaceStore(dir, codec).load()).rejects.toThrow()
  })
  it('allows plaintext on a new profile only when encryption is unavailable, upgrades when available', async () => {
    available = false
    const store = new WorkspaceStore(dir, codec)
    await store.load()
    await store.save(light())
    expect(JSON.parse(await readFile(join(dir, STORE_FILE), 'utf8')).encoding).toBe('plain')
    available = true
    const upgraded = new WorkspaceStore(dir, codec)
    expect((await upgraded.load()).snapshot.theme).toBe('light')
    await upgraded.save(light())
    expect(JSON.parse(await readFile(join(dir, STORE_FILE), 'utf8')).encoding).toBe('encrypted')
  })
  it('never downgrades an unsupported future envelope to the backup', async () => {
    await writeFile(join(dir, STORE_FILE), JSON.stringify({ format: 99 }))
    await expect(new WorkspaceStore(dir, codec).load()).rejects.toThrow()
  })
  it('preserves the rolling backup on a redundant save and a durable pre-import checkpoint', async () => {
    const store = new WorkspaceStore(dir, codec)
    await store.load()
    await store.save(emptySnapshot())
    await store.save(light())
    const previous = await readFile(join(dir, BACKUP_FILE))
    await store.save(light())
    expect(await readFile(join(dir, BACKUP_FILE))).toEqual(previous)
    await store.checkpoint(light())
    await store.save(emptySnapshot())
    const checkpoint = (await readdir(dir)).find(name => name.startsWith('workspace.pre-import-'))
    expect(checkpoint).toBeDefined()
    const saved = JSON.parse(await readFile(join(dir, checkpoint!), 'utf8'))
    const decoded = await codec.decrypt(Buffer.from(saved.payload, 'base64'))
    expect(JSON.parse(typeof decoded === 'string' ? decoded : decoded.text).theme).toBe('light')
  })
  it('recovers a corrupted plaintext workspace when no encrypted predecessor exists', async () => {
    available = false
    const store = new WorkspaceStore(dir, codec)
    await store.load()
    await store.save(emptySnapshot())
    await store.save(light())
    await writeFile(join(dir, STORE_FILE), 'corrupt')
    expect((await new WorkspaceStore(dir, codec).load()).source).toBe('backup')
  })
  it('uses a valid primary without depending on a damaged backup', async () => {
    const store = new WorkspaceStore(dir, codec)
    await store.load()
    await store.save(light())
    await writeFile(join(dir, BACKUP_FILE), 'bad backup')
    expect((await new WorkspaceStore(dir, codec).load()).snapshot.theme).toBe('light')
  })
  it('cleans temporary files after an atomic replacement fails', async () => {
    const target = join(dir, 'target')
    await mkdir(target)
    await writeFile(join(target, 'sentinel'), 'keep')
    await expect(atomicWrite(target, 'new data')).rejects.toThrow()
    expect(await readFile(join(target, 'sentinel'), 'utf8')).toBe('keep')
    expect((await readdir(dir)).some(name => name.endsWith('.tmp'))).toBe(false)
  })
  it('re-encrypts unchanged state when the OS reports key rotation', async () => {
    const store = new WorkspaceStore(dir, codec)
    await store.load()
    await store.save(light())
    let encryptedCount = 0
    const rotating: WorkspaceCrypto = {
      ...codec,
      encrypt: async text => { encryptedCount++; return codec.encrypt(text) },
      decrypt: async bytes => { const result = await codec.decrypt(bytes); return { text: typeof result === 'string' ? result : result.text, shouldReEncrypt: true } }
    }
    const rotated = new WorkspaceStore(dir, rotating)
    await rotated.load()
    await rotated.save(light())
    expect(encryptedCount).toBe(2)
  })
  it('keeps later saves possible after a failed write', async () => {
    const store = new WorkspaceStore(dir, codec)
    await store.load()
    await store.save(light())
    available = false
    await expect(store.save(emptySnapshot())).rejects.toThrow()
    available = true
    await store.save(emptySnapshot())
    expect((await new WorkspaceStore(dir, codec).load()).snapshot.theme).toBe('dark')
  })
})
