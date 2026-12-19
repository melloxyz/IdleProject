import { randomUUID } from 'node:crypto'
import { CACHE_REVIEW_TTL_MS, cacheBytes, cacheSelection, validCacheToken, type CacheRow, type CacheReview, type CacheOutcome, type CacheRun } from '../shared/cacheMaintenance'

export type CacheTarget = { id: string; name: string; game: string; identity: object; session: { getCacheSize(): Promise<number>; clearCache(): Promise<void> } }
type Ports = {
  resolve(id: string): CacheTarget | null
  describe?(id: string): Omit<CacheRow, 'bytes'>
  allowed(): boolean
  confirm(rows: readonly CacheRow[]): Promise<boolean>
  progress?(completed: number, total: number): void
  now?: () => number
  token?: () => string
}
type Entry = { target: CacheTarget; row: CacheRow }
type Review = { token: string; created: number; entries: Entry[] }
const rowFor = (target: CacheTarget, bytes: number | null): CacheRow => ({
  id: target.id, name: target.name, game: target.game, status: bytes === null ? 'unavailable' : 'measured', bytes
})

/** No renderer authority, filesystem access, or storage API. The host supplies
 * exact owned/idle native targets and guards lifecycle mutations while reserved. */
export class CacheMaintenance {
  private review: Review | null = null
  private generation = 0
  private held: string | null = null
  private activeIds: readonly string[] = []
  private running = false
  private idle: Promise<void> = Promise.resolve()

  constructor(private readonly ports: Ports) {}
  get busy(): boolean { return this.running }
  reserved(id: string): boolean { return this.held === id }
  reservedId(): string | null { return this.held }
  waitForIdle(): Promise<void> { return this.idle }
  cancel(): void { this.generation++; this.review = null }
  invalidateAccount(id: string): void {
    if (this.activeIds.includes(id) || this.review?.entries.some(e => e.target.id === id)) this.cancel()
  }
  private now(): number { return this.ports.now?.() ?? performance.now() }
  private current(generation: number): boolean { return this.generation === generation && this.ports.allowed() }
  private valid(target: CacheTarget): boolean {
    const current = this.ports.resolve(target.id)
    return current !== null && current.id === target.id && current.identity === target.identity &&
      current.session === target.session && current.name === target.name && current.game === target.game
  }
  private async size(target: CacheTarget): Promise<number | null> {
    try { return cacheBytes(await target.session.getCacheSize()) } catch { return null }
  }
  private async run<T>(ids: readonly string[], action: () => Promise<T>): Promise<T> {
    this.running = true
    this.activeIds = ids
    let finish!: () => void
    this.idle = new Promise<void>(resolve => { finish = resolve })
    try { return await action() }
    finally { this.held = null; this.activeIds = []; this.running = false; finish() }
  }
  private async measure(ids: readonly string[], generation: number): Promise<{ rows: CacheRow[]; entries: Entry[] }> {
    const rows: CacheRow[] = [], entries: Entry[] = []
    for (const id of ids) {
      if (!this.current(generation)) break
      this.held = id
      try {
        const target = this.ports.resolve(id)
        if (!target) {
          rows.push({ ...(this.ports.describe?.(id) ?? {id,name:id,game:'',status:'unavailable' as const}), bytes:null })
          continue
        }
        const bytes = await this.size(target)
        if (!this.current(generation)) break
        const row = rowFor(target, this.valid(target) ? bytes : null)
        rows.push(row)
        if (row.bytes !== null && row.bytes > 0) entries.push({ target, row })
      } finally { this.held = null }
    }
    return { rows, entries }
  }
  async inspect(input: unknown): Promise<CacheRow[] | null> {
    const ids = cacheSelection(input)
    if (!ids || this.busy || !this.ports.allowed()) return null
    this.cancel()
    const generation = this.generation
    return this.run(ids, async () => {
      const { rows } = await this.measure(ids, generation)
      return this.current(generation) ? rows : null
    })
  }
  async prepare(input: unknown): Promise<CacheReview | null> {
    const ids = cacheSelection(input)
    if (!ids || this.busy || !this.ports.allowed()) return null
    this.cancel()
    const generation = this.generation
    return this.run(ids, async () => {
      const { entries } = await this.measure(ids, generation)
      if (!this.current(generation) || entries.length !== ids.length || !entries.every(e => this.valid(e.target))) return null
      const token = this.ports.token?.() ?? randomUUID()
      this.review = { token, created: this.now(), entries }
      return { token, rows: entries.map(e => ({...e.row})) }
    })
  }
  private fresh(review: Review): boolean {
    const age = this.now() - review.created
    return age >= 0 && age < CACHE_REVIEW_TTL_MS
  }
  async execute(input: unknown): Promise<CacheRun> {
    if (this.busy) return { status: 'busy' }
    const review = this.review
    if (!validCacheToken(input) || !review || review.token !== input) return { status: 'stale' }
    this.review = null
    const generation = this.generation
    const eligible = () => this.current(generation) && this.fresh(review) && review.entries.every(e => this.valid(e.target))
    if (!eligible()) return { status: 'stale' }
    return this.run(review.entries.map(e => e.target.id), async () => {
      let confirmed: boolean
      try { confirmed = await this.ports.confirm(review.entries.map(e => ({...e.row}))) } catch { return {status:'canceled'} }
      if (!confirmed) return { status: 'canceled' }
      if (!eligible()) return { status: 'stale' }
      const results: CacheOutcome[] = []
      let attempted = false
      for (const {target} of review.entries) {
        const outcome: CacheOutcome = {id:target.id,status:'skipped',before:null,after:null}
        this.held = target.id
        try {
          if (!this.current(generation)) outcome.status = 'canceled'
          else if (this.valid(target)) {
            outcome.before = await this.size(target)
            if (!attempted && !eligible()) return { status: 'stale' }
            if (!this.current(generation)) outcome.status = 'canceled'
            else if (this.valid(target) && outcome.before !== null && outcome.before > 0) {
              try {
                attempted = true
                await target.session.clearCache()
                outcome.status = 'cleared'
                if (this.valid(target)) outcome.after = await this.size(target)
              } catch { outcome.status = 'failed' }
            }
          }
        } finally { this.held = null }
        results.push(outcome)
        try { this.ports.progress?.(results.length, review.entries.length) } catch { /* shell gone */ }
      }
      return { status:'finished', results }
    })
  }
}
