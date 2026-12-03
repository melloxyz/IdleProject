import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { atomicWrite, readBounded } from '@shared/workspaceStore'
import { CATALOG_LIMITS, parseCatalog } from '@shared/catalog/validation'

export const IMAGE_LIMIT = 1024 * 1024
const CACHE_LIMIT = Math.ceil(CATALOG_LIMITS.bytes * 4 / 3) + 4096
export type CacheRecord = { raw: string; etag: string | null; checkedAt: number }
export const hashBytes = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
export function safeEtag(value: unknown): string | null {
  return typeof value === 'string' && value.length <= 256 && /^(?:W\/)?"[\x21\x23-\x7e]*"$/.test(value) ? value : null
}
const hashPattern = /^[a-f0-9]{64}$/
export class CatalogDisk {
  constructor(private readonly root: string) {}
  private get catalogPath(): string { return join(this.root, 'catalog-cache.json') }
  async load(): Promise<CacheRecord | null> {
    try {
      const obj = JSON.parse((await readBounded(this.catalogPath, CACHE_LIMIT)).toString('utf8'))
      if (obj?.format !== 1 || typeof obj.raw !== 'string' || !Number.isSafeInteger(obj.checkedAt) || obj.checkedAt < 0 ||
          (obj.etag !== null && safeEtag(obj.etag) === null) || !hashPattern.test(obj.sha256)) return null
      const data = Buffer.from(obj.raw, 'base64')
      if (data.toString('base64') !== obj.raw || hashBytes(data) !== obj.sha256) return null
      parseCatalog(data)
      return { raw: new TextDecoder('utf-8', {fatal:true}).decode(data), etag: obj.etag, checkedAt: obj.checkedAt }
    } catch { return null }
  }
  async save(record: CacheRecord): Promise<void> {
    const data = Buffer.from(record.raw, 'utf8')
    parseCatalog(data)
    if (!Number.isSafeInteger(record.checkedAt) || record.checkedAt < 0 ||
        (record.etag !== null && safeEtag(record.etag) === null)) throw new Error('Invalid cache record')
    await atomicWrite(this.catalogPath, JSON.stringify({format:1, raw:data.toString('base64'), sha256:hashBytes(data), etag:record.etag, checkedAt:record.checkedAt}))
  }
  // Sixteen fixed slots, each <=1 MiB; collisions evict rather than growing disk usage.
  private imagePath(hash: string): string {
    if (!hashPattern.test(hash)) throw new Error('Invalid asset digest')
    return join(this.root, 'image-' + hash[0] + '.bin')
  }
  async readImage(hash: string): Promise<Buffer | null> {
    try {
      const data = await readBounded(this.imagePath(hash), IMAGE_LIMIT)
      return hashBytes(data) === hash ? data : null
    } catch { return null }
  }
  async saveImage(hash: string, bytes: Buffer): Promise<void> {
    if (bytes.length > IMAGE_LIMIT || hashBytes(bytes) !== hash) throw new Error('Invalid image bytes')
    await atomicWrite(this.imagePath(hash), bytes)
  }
}
