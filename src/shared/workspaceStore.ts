import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, rename, rm, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { decodeWorkspace, MAX_DOCUMENT_BYTES, WorkspaceDocumentError } from './workspaceDocument'
import { applyAction, emptySnapshot } from './workspace'
import { isSafeId } from './security'
import type { WorkspaceSnapshot } from './types'

export const STORE_FILE = 'workspace.store.json'
export const BACKUP_FILE = 'workspace.store.bak'
export const LEGACY_RETIREMENTS_FILE = 'workspace.retired-accounts.json'
type LegacyRetirement = 'pending' | 'cleared' | 'clear-pending'
const MAX_STORE_BYTES = MAX_DOCUMENT_BYTES * 2
type Encoding = 'encrypted' | 'plain'
type Envelope = { format: 1; encoding: Encoding; payload: string; sha256: string }
export type WorkspaceCrypto = {
  available: () => Promise<boolean>
  encrypt: (text: string) => Promise<Buffer>
  decrypt: (bytes: Buffer) => Promise<string | { text: string; shouldReEncrypt: boolean }>
}
type Source = 'new' | 'primary' | 'backup' | 'legacy-encrypted' | 'legacy-plain' | 'legacy-empty'
export type LoadResult = { snapshot: WorkspaceSnapshot; source: Source }
type Stored = { snapshot: WorkspaceSnapshot; encrypted: boolean; envelope?: Buffer; shouldReEncrypt?: boolean }
const digest = (value: Buffer): string => createHash('sha256').update(value).digest('hex')
const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException)?.code === 'ENOENT'

export async function readBounded(path: string, limit = MAX_DOCUMENT_BYTES): Promise<Buffer> {
  const handle = await open(path, 'r')
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > limit) throw new Error('Workspace file exceeds supported size')
    const data = Buffer.alloc(stat.size + 1)
    let length = 0
    while (length < data.length) {
      const { bytesRead } = await handle.read(data, length, data.length - length, length)
      if (!bytesRead) break
      length += bytesRead
    }
    if (length > stat.size) throw new Error('Workspace file changed while reading')
    return data.subarray(0, length)
  } finally { await handle.close() }
}

async function optionalFile(path: string): Promise<Buffer | null> {
  try { return await readBounded(path, MAX_STORE_BYTES) }
  catch (error) { if (missing(error)) return null; throw error }
}

/** Same-directory exclusive temporary file, file fsync, atomic replacement, best-effort POSIX directory sync. */
export async function atomicWrite(path: string, data: Buffer | string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    const file = await open(temp, 'wx', 0o600)
    try { await file.writeFile(data); await file.sync() } finally { await file.close() }
    await rename(temp, path)
    if (process.platform !== 'win32') {
      try {
        const dir = await open(dirname(path), 'r')
        try { await dir.sync() } finally { await dir.close() }
      } catch { /* Some filesystems do not support directory fsync. */ }
    }
  } finally { await rm(temp, { force: true }).catch(() => undefined) }
}

function parseJson(bytes: Buffer | string): unknown {
  return JSON.parse(bytes.toString().replace(/^\uFEFF/, ''))
}

export class WorkspaceStore {
  private previous: Stored | null = null
  private corrupt: Buffer | null = null
  private loaded = false
  private primaryCurrent = false
  private tail: Promise<void> = Promise.resolve()
  private legacyRetirements = new Map<string, LegacyRetirement>()

  constructor(private readonly root: string, private readonly crypto: WorkspaceCrypto) {}

  private path(name: string): string { return join(this.root, name) }

  // Compatibility with already-published 0.4.34 profiles only. New operations
  // never create this journal. Keep historical deletion identities for old backups.
  private async readLegacyRetirements(): Promise<void> {
    const path = this.path(LEGACY_RETIREMENTS_FILE)
    try {
      const stat = await lstat(path)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_DOCUMENT_BYTES) throw Error('Invalid legacy account records')
    } catch (error) { if (missing(error)) return; throw error }
    const raw = parseJson(await readBounded(path, MAX_DOCUMENT_BYTES))
    if (!raw || typeof raw !== 'object' || !('format' in raw) || raw.format !== 1 ||
        !('entries' in raw) || !Array.isArray(raw.entries)) throw Error('Invalid legacy account records')
    const next = new Map<string, LegacyRetirement>()
    for (const entry of raw.entries) {
      if (!Array.isArray(entry) || entry.length !== 2 || !isSafeId(entry[0]) || next.has(entry[0]) ||
          (entry[1] !== 'pending' && entry[1] !== 'cleared' && entry[1] !== 'clear-pending')) throw Error('Invalid legacy account records')
      next.set(entry[0], entry[1])
    }
    this.legacyRetirements = next
  }

  private applyLegacyRetirements(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
    if (!this.legacyRetirements.size) return snapshot
    let result = snapshot
    for (const id of Object.keys(snapshot.accounts)) {
      const state = this.legacyRetirements.get(id)
      if (state === 'clear-pending') result = applyAction(result, { type: 'account/setStatus', id, status: 'closed' })
      else if (state) result = applyAction(result, { type: 'account/delete', id })
    }
    const lastRunningAccountIds = result.lastRunningAccountIds.filter(id => !this.legacyRetirements.has(id))
    return { ...result, lastRunningAccountIds }
  }

  legacyCleanupIds(): string[] {
    return [...this.legacyRetirements].filter(([,state]) => state !== 'cleared').map(([id]) => id)
  }

  /** Called only during startup, before exposing any views or IPC. Retry safely on failure. */
  async completeLegacyTransition(snapshot: WorkspaceSnapshot, cleanup: (id: string) => Promise<void>): Promise<void> {
    if (!this.loaded) throw Error('Workspace not loaded')
    const pending = this.legacyCleanupIds()
    if (!pending.length) return
    for (const id of pending) await cleanup(id)
    // Save both canonical states under the existing encryption policy before
    // acknowledging the old operation. A failed write leaves its intent intact.
    await this.save(snapshot)
    const next = new Map(this.legacyRetirements)
    for (const id of pending) {
      if (next.get(id) === 'clear-pending') next.delete(id)
      else next.set(id, 'cleared')
    }
    await atomicWrite(this.path(LEGACY_RETIREMENTS_FILE), JSON.stringify({format:1,entries:[...next]}))
    this.legacyRetirements = next
  }

  private async decode(bytes: Buffer): Promise<Stored> {
    const raw = parseJson(bytes) as Partial<Envelope> | null
    if (!raw || typeof raw !== 'object') throw new Error('Invalid workspace envelope')
    if (typeof raw.format === 'number' && raw.format !== 1) throw new WorkspaceDocumentError('unsupported')
    if (raw.format !== 1 || (raw.encoding !== 'encrypted' && raw.encoding !== 'plain') ||
        typeof raw.payload !== 'string' || typeof raw.sha256 !== 'string') throw new Error('Invalid workspace envelope')
    const payload = Buffer.from(raw.payload, 'base64')
    if (payload.toString('base64') !== raw.payload || digest(payload) !== raw.sha256) throw new Error('Workspace checksum mismatch')
    const encrypted = raw.encoding === 'encrypted'
    if (encrypted && !await this.crypto.available()) throw new Error('Workspace encryption unavailable')
    const decoded = encrypted ? await this.crypto.decrypt(payload) : payload.toString('utf8')
    const json = typeof decoded === 'string' ? decoded : decoded.text
    if (Buffer.byteLength(json) > MAX_DOCUMENT_BYTES) throw new Error('Workspace exceeds supported size')
    return { snapshot: decodeWorkspace(parseJson(json), 'disk'), encrypted, envelope: bytes, shouldReEncrypt: typeof decoded !== 'string' && decoded.shouldReEncrypt }
  }

  async load(): Promise<LoadResult> {
    if (this.loaded) throw new Error('Workspace already loaded')
    await this.readLegacyRetirements()
    const primary = await optionalFile(this.path(STORE_FILE))
    // Read the backup only if needed; a valid primary must not depend on a damaged backup.
    const backup = primary ? null : await optionalFile(this.path(BACKUP_FILE))
    let source: Source
    if (primary || backup) {
      if (primary) {
        try { this.previous = await this.decode(primary) }
        catch (error) {
          if (error instanceof WorkspaceDocumentError && error.code === 'unsupported') throw error
          const fallback = await optionalFile(this.path(BACKUP_FILE))
          if (!fallback) throw new Error('Workspace unreadable; no valid backup', { cause: error })
          const recovered = await this.decode(fallback)
          // A plaintext backup must never silently replace an encrypted primary.
          let encryptedPrimary = false
          try { encryptedPrimary = (parseJson(primary) as Partial<Envelope>)?.encoding === 'encrypted' } catch { /* unreadable envelope */ }
          // The writer always upgrades the backup before committing an encrypted primary.
          // An encrypted legacy file is also evidence that plaintext must not be used.
          if (!recovered.encrypted && (encryptedPrimary || await optionalFile(this.path('workspace.enc')))) {
            throw new Error('Encrypted workspace cannot recover from plaintext', { cause: error })
          }
          this.previous = recovered
          this.corrupt = primary
        }
      } else if (backup) {
        const recovered = await this.decode(backup)
        if (!recovered.encrypted && await optionalFile(this.path('workspace.enc'))) throw new Error('Encrypted workspace cannot recover from plaintext')
        this.previous = recovered
      }
      source = primary && !this.corrupt ? 'primary' : 'backup'
      this.primaryCurrent = source === 'primary'
    } else {
      const legacyEncrypted = await optionalFile(this.path('workspace.enc'))
      if (legacyEncrypted?.length === 0) {
        // Only the exact legacy zero-byte case in an unused profile is recoverable
        // without user intervention. Never reset a profile with other recovery evidence.
        const entries = await readdir(this.root)
        const hasEvidence = entries.some(name => {
          const lower = name.toLowerCase()
          return lower === 'partitions' || (lower.startsWith('workspace.') && lower !== 'workspace.enc')
        })
        if (hasEvidence) throw new Error('Empty legacy workspace with existing recovery evidence')
        // Retain the original zero-byte file. The caller persists a new canonical store.
        source = 'legacy-empty'
      } else if (legacyEncrypted) {
        if (!await this.crypto.available()) throw new Error('Legacy workspace encryption unavailable')
        const decoded = await this.crypto.decrypt(legacyEncrypted)
        const json = typeof decoded === 'string' ? decoded : decoded.text
        if (Buffer.byteLength(json) > MAX_DOCUMENT_BYTES) throw new Error('Workspace exceeds supported size')
        this.previous = { snapshot: decodeWorkspace(parseJson(json), 'disk'), encrypted: true }
        source = 'legacy-encrypted'
      } else {
        const legacyPlain = await optionalFile(this.path('workspace.json'))
        if (legacyPlain) {
          if (legacyPlain.length > MAX_DOCUMENT_BYTES) throw new Error('Workspace exceeds supported size')
          this.previous = { snapshot: decodeWorkspace(parseJson(legacyPlain), 'disk'), encrypted: false }
          source = 'legacy-plain'
        } else source = 'new'
      }
    }
    this.loaded = true
    return { snapshot: structuredClone(this.applyLegacyRetirements(this.previous?.snapshot ?? emptySnapshot())), source }
  }

  private async encode(snapshot: WorkspaceSnapshot, encrypted: boolean): Promise<Buffer> {
    const json = JSON.stringify(snapshot)
    if (Buffer.byteLength(json) > MAX_DOCUMENT_BYTES) throw new Error('Workspace exceeds supported size')
    const payload = encrypted ? await this.crypto.encrypt(json) : Buffer.from(json)
    if (payload.length === 0) throw new Error('Workspace encryption returned an empty payload')
    const envelope: Envelope = { format: 1, encoding: encrypted ? 'encrypted' : 'plain', payload: payload.toString('base64'), sha256: digest(payload) }
    const bytes = Buffer.from(JSON.stringify(envelope))
    if (bytes.length > MAX_STORE_BYTES) throw new Error('Workspace exceeds supported size')
    return bytes
  }

  /** A pre-import checkpoint is separate from the rolling backup and never overwritten. */
  checkpoint(snapshot: WorkspaceSnapshot): Promise<void> {
    if (!this.loaded) return Promise.reject(new Error('Workspace must load successfully before checkpointing'))
    const captured = structuredClone(snapshot)
    const task = this.tail.then(async () => {
      const encrypted = await this.crypto.available()
      if (!encrypted && this.previous?.encrypted) throw new Error('Refusing to downgrade workspace encryption')
      const bytes = await this.encode(this.applyLegacyRetirements(decodeWorkspace(captured, 'disk')), encrypted)
      await atomicWrite(this.path('workspace.pre-import-' + randomUUID() + '.bak'), bytes)
    })
    this.tail = task.catch(() => undefined)
    return task
  }

  save(snapshot: WorkspaceSnapshot): Promise<void> {
    if (!this.loaded) return Promise.reject(new Error('Workspace must load successfully before saving'))
    const captured = structuredClone(snapshot)
    const task = this.tail.then(async () => {
      const validated = this.applyLegacyRetirements(decodeWorkspace(captured, 'disk'))
      const encrypted = await this.crypto.available()
      if (!encrypted && this.previous?.encrypted) throw new Error('Refusing to downgrade workspace encryption')
      if (!this.legacyCleanupIds().length && this.primaryCurrent && this.previous?.envelope && !this.previous.shouldReEncrypt &&
          this.previous.encrypted === encrypted && JSON.stringify(this.previous.snapshot) === JSON.stringify(validated)) return
      const next = await this.encode(validated, encrypted)
      if (this.corrupt) {
        await atomicWrite(this.path('workspace.corrupt-' + randomUUID()), this.corrupt)
        this.corrupt = null
      }
      if (this.previous) {
        const prior = this.applyLegacyRetirements(this.previous.snapshot)
        const backup = this.previous.encrypted === encrypted && this.previous.envelope && !this.previous.shouldReEncrypt &&
          JSON.stringify(prior) === JSON.stringify(this.previous.snapshot)
          ? this.previous.envelope : await this.encode(prior, encrypted)
        await atomicWrite(this.path(BACKUP_FILE), backup)
      }
      await atomicWrite(this.path(STORE_FILE), next)
      this.previous = { snapshot: validated, encrypted, envelope: next }
      this.primaryCurrent = true
    })
    this.tail = task.catch(() => undefined)
    return task
  }
}
