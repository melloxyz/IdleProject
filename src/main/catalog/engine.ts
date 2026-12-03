import type { CatalogFailure, CatalogSnapshot } from '@shared/catalog/status'
import { parseCatalog } from '@shared/catalog/validation'
import type { GameCatalog } from '@shared/catalog/types'
import { CatalogDisk, type CacheRecord } from './disk'
import { requestCatalog, type CatalogResponse } from './transport'

export const TTL = 24 * 60 * 60 * 1000
export const RETRY = 60 * 1000
export type CatalogTransport = (etag: string|null) => Promise<CatalogResponse>
export class CatalogEngine {
  private current: CatalogSnapshot
  private record: CacheRecord|null = null
  private loading: Promise<void>|null = null
  private pending: Promise<CatalogSnapshot>|null = null
  private attempted: number|null = null
  constructor(bundle: string, private readonly disk: CatalogDisk,
    private readonly request: CatalogTransport = requestCatalog, private readonly now = Date.now,
    private readonly online = true) {
    let catalog: GameCatalog
    let error: CatalogFailure|null = null
    try { catalog = parseCatalog(bundle) }
    catch { catalog = {schemaVersion:1,revision:0,entries:[]}; error = 'invalid' }
    this.current = {catalog,source:'bundled',state:error?'error':'ready',checkedAt:null,error}
  }
  private init(): Promise<void> {
    return this.loading ??= this.load()
  }
  private async load(): Promise<void> {
    const cached = await this.disk.load()
    if (!cached) return
    try {
      const catalog = parseCatalog(cached.raw)
      if (catalog.revision < this.current.catalog.revision ||
          (catalog.revision === this.current.catalog.revision && JSON.stringify(catalog) !== JSON.stringify(this.current.catalog))) return
      this.record = cached
      this.current = {catalog,source:'cache',state:'ready',checkedAt:cached.checkedAt <= this.now() ? cached.checkedAt : null,error:null}
    } catch { /* Invalid cache cannot block the bundle. */ }
  }
  async snapshot(): Promise<CatalogSnapshot> {
    await this.init()
    return structuredClone(this.current)
  }
  async refresh(manual: boolean): Promise<CatalogSnapshot> {
    await this.init()
    if (this.pending) return this.pending
    if (!this.online) return this.failure('offline')
    const now = this.now()
    if (!manual && this.current.checkedAt !== null && now >= this.current.checkedAt && now - this.current.checkedAt < TTL) return this.snapshot()
    if (this.attempted !== null && now >= this.attempted && now - this.attempted < RETRY) return this.snapshot()
    this.attempted = now
    this.current = {...this.current,state:'refreshing',error:null}
    this.pending = this.perform().finally(() => {this.pending = null})
    return this.pending
  }
  private failure(error: CatalogFailure): CatalogSnapshot {
    this.current = {...this.current,state:'error',error}
    return structuredClone(this.current)
  }
  private async perform(): Promise<CatalogSnapshot> {
    let result: CatalogResponse
    try { result = await this.request(this.record?.etag ?? null) } catch { return this.failure('network') }
    let catalog: GameCatalog
    let next: CacheRecord
    const checkedAt = this.now()
    if (result.kind === 'unchanged') {
      if (!this.record?.etag) return this.failure('invalid')
      catalog = this.current.catalog
      next = {...this.record,checkedAt}
    } else {
      try {
        catalog = parseCatalog(result.bytes)
        if (catalog.revision < this.current.catalog.revision) return this.failure('stale')
        if (catalog.revision === this.current.catalog.revision && JSON.stringify(catalog) !== JSON.stringify(this.current.catalog)) return this.failure('invalid')
        next = {raw:new TextDecoder('utf-8',{fatal:true}).decode(result.bytes),etag:result.etag,checkedAt}
      } catch { return this.failure('invalid') }
    }
    try { await this.disk.save(next) } catch { return this.failure('storage') }
    this.record = next
    this.current = {catalog,source:'remote',state:'ready',checkedAt,error:null}
    return this.snapshot()
  }
}
