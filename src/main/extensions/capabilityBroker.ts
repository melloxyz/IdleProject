import { isExtensionOrigin, type ExtensionPermission } from '../../shared/extensions/manifest'

export type Authority = Readonly<{ digest: string; origin: string; revision: number; permissions: readonly ExtensionPermission[] }>
export type LiveAccount = Readonly<{ origin: string; generation: number }>
type Target = Readonly<{ accountId: string; origin: string; generation: number }>
type ResolveAuthority = (extension: string, account: string) => Authority | null
type ResolveLive = (account: string) => LiveAccount | null
type ReadProvider = (target: Target, signal: AbortSignal) => Promise<unknown>
export type GameRead = Readonly<{ level: number; name: string }>
type Lease = Readonly<{ extension: string; accountId: string; digest: string }>
type Grant = { lease: Lease; target: Target; revision: number; pending?: AbortController }

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const extensionId = /^[a-z][a-z0-9-]{0,31}\.[a-z][a-z0-9-]{0,31}$/
const sha = /^[a-f0-9]{64}$/
const exact = (pattern: RegExp, value: string) => typeof value === 'string' && pattern.exec(value)?.[0] === value
const denied = (): never => { throw new Error('extension-access-denied') }
const counter = (value: number) => Number.isSafeInteger(value) && value > 0
const MAX_LEASES = 64
const READ_TIMEOUT_MS = 2_000

// A fixed, synthetic projection for this checkpoint, NOT an agreed game schema.
// The trusted provider must already normalize data; no raw response, URL, headers,
// cookies, credentials, arbitrary property path or renderer object crosses this API.
function project(value: unknown): GameRead {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return denied()
  const level = Object.getOwnPropertyDescriptor(value, 'level')?.value
  const name = Object.getOwnPropertyDescriptor(value, 'name')?.value
  if (!Number.isSafeInteger(level) || level < 0 || level > 1_000_000 ||
      typeof name !== 'string' || name.length < 1 || name.length > 80 ||
      /[\p{Cc}\p{Cf}]/u.test(name)) return denied()
  return Object.freeze({ level, name })
}

// Main-only, ephemeral, object-identity leases. Never serialize a lease or expose
// this class, its provider or resolver to a renderer. Registry consent is not a grant.
export class ProjectedCapabilityBroker<T> {
  private readonly grants = new Map<Lease, Grant>()
  // Revoking a lease cannot forcibly stop a non-cooperative provider. Count actual
  // unsettled operations independently of leases, without retaining their results.
  private readonly running = new Set<string>()
  constructor(private readonly authority: ResolveAuthority, private readonly live: ResolveLive, private readonly provider: ReadProvider, private readonly projection: (value: unknown) => T) {}

  open(extension: string, accountId: string, digest: string): Lease {
    if (!exact(extensionId, extension) || !exact(uuid, accountId) || !exact(sha, digest)) return denied()
    for (const g of this.grants.values()) {
      if (!this.valid(g)) this.close(g.lease)
    }
    if (this.grants.size >= MAX_LEASES) return denied()
    for (const g of this.grants.values()) {
      if (g.lease.extension === extension && g.lease.accountId === accountId) return denied()
    }
    const a = this.authority(extension, accountId), l = this.live(accountId)
    if (!a || !l || a.digest !== digest || a.origin !== l.origin || !isExtensionOrigin(l.origin) ||
        !counter(a.revision) || !counter(l.generation) || !a.permissions.includes('game.state.read')) return denied()
    const lease = Object.freeze({ extension, accountId, digest })
    const target = Object.freeze({ accountId, origin: l.origin, generation: l.generation })
    this.grants.set(lease, { lease, target, revision: a.revision })
    return lease
  }
  private valid(g: Grant): boolean {
    const a = this.authority(g.lease.extension, g.lease.accountId)
    const l = this.live(g.lease.accountId)
    return !!a && !!l && this.grants.get(g.lease) === g && a.digest === g.lease.digest &&
      a.revision === g.revision && a.origin === g.target.origin && l.origin === g.target.origin &&
      l.generation === g.target.generation && a.permissions.includes('game.state.read')
  }
  async read(lease: Lease): Promise<T> {
    const g = this.grants.get(lease)
    if (!g || g.pending) return denied()
    if (!this.valid(g)) { this.close(lease); return denied() }
    const scope = `${lease.extension}:${lease.accountId}`
    if (this.running.has(scope) || this.running.size >= MAX_LEASES) return denied()
    this.running.add(scope)
    const controller = new AbortController()
    g.pending = controller
    let timer: ReturnType<typeof setTimeout> | undefined
    let abort: (() => void) | undefined
    try {
      const interrupted = new Promise<never>((_resolve, reject) => {
        abort = () => reject(new Error('extension-access-denied'))
        controller.signal.addEventListener('abort', abort, { once: true })
        timer = setTimeout(() => controller.abort(), READ_TIMEOUT_MS)
      })
      const operation = (async () => {
        try { return await this.provider(g.target, controller.signal) }
        finally { this.running.delete(scope) }
      })()
      const value = await Promise.race([operation, interrupted])
      if (controller.signal.aborted || !this.valid(g)) { this.close(lease); return denied() }
      return this.projection(value)
    } catch {
      if (controller.signal.aborted) this.close(lease)
      // Do not propagate provider error text or payloads.
      return denied()
    } finally {
      clearTimeout(timer)
      if (abort) controller.signal.removeEventListener('abort', abort)
      g.pending = undefined
    }
  }
  close(lease: Lease): void {
    const g = this.grants.get(lease)
    if (!g) return
    this.grants.delete(lease)
    g.pending?.abort()
  }
  revokeAccount(accountId: string): void {
    for (const g of this.grants.values()) if (g.lease.accountId === accountId) this.close(g.lease)
  }
  revokeAll(): void {
    for (const lease of this.grants.keys()) this.close(lease)
  }
}

// Preserve the original synthetic proof without widening its result contract.
export class CapabilityBroker extends ProjectedCapabilityBroker<GameRead> {
  constructor(authority: ResolveAuthority, live: ResolveLive, provider: ReadProvider) {
    super(authority, live, provider, project)
  }
}
