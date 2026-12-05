import { extensionCompatible, parseExtensionJson, parseExtensionManifest, type ExtensionManifest } from '../extensions/manifest'
import { compareUpdateVersions, updateChannel } from '../updatePolicy'
import { dashboardManifestCompatible } from '../extensions/dynamicDashboard'

export const MARKETPLACE_REPOSITORY = 'melloxyz/IdleProject-Marketplace'
export const marketplaceLimits = Object.freeze({
  catalogBytes: 2 * 1024 * 1024, entries: 500, releasesPerEntry: 20, revocations: 1000,
  packageBytes: 1_500_000, maxValiditySeconds: 7 * 86400, futureSkewSeconds: 300
})
export const marketplaceCategories = ['analytics', 'dashboards', 'utilities', 'game-specific'] as const
type Category = typeof marketplaceCategories[number]
type Publisher = Readonly<{ namespace: string; githubId: number; githubLogin: string }>
export type MarketplaceRelease = Readonly<{
  manifest: ExtensionManifest; sha256: string; size: number; sourceCommit: string; releaseId: number; assetId: number
}>
type Entry = Readonly<{ publisher: Publisher; category: Category; releases: readonly MarketplaceRelease[] }>
type Revocation = Readonly<{ id: string; version: string; sha256: string; reason: 'security' | 'policy' | 'withdrawn' }>
export type MarketplaceCatalog = Readonly<{
  schemaVersion: 1; revision: number; issuedAt: number; expiresAt: number
  entries: readonly Entry[]; revocations: readonly Revocation[]
}>
type Code = 'invalid-catalog' | 'catalog-limit' | 'duplicate-identity' | 'invalid-publisher' | 'invalid-revocation'
export class MarketplaceValidationError extends Error {
  constructor(readonly code: Code) { super(code); this.name = 'MarketplaceValidationError' }
}
function fail(code: Code = 'invalid-catalog'): never { throw new MarketplaceValidationError(code) }
function fields(v: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length ||
      keys.some(k => !Object.hasOwn(v, k))) fail()
  return v as Record<string, unknown>
}
function list(v: unknown, max: number): unknown[] {
  if (!Array.isArray(v)) fail()
  if (v.length > max) fail('catalog-limit')
  return v
}
function str(v: unknown, pattern: RegExp): string {
  if (typeof v !== 'string' || pattern.exec(v)?.[0] !== v) fail()
  return v
}
function integer(v: unknown, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 1 || v > max) fail()
  return v
}
const idPattern = /^[a-z][a-z0-9-]{0,31}\.[a-z][a-z0-9-]{0,31}$/
const digestPattern = /^[a-f0-9]{64}$/
function unique<T>(set: Set<T>, value: T) {
  if (set.has(value)) fail('duplicate-identity')
  set.add(value)
}
function version(v: unknown): string {
  if (typeof v !== 'string') fail()
  try { updateChannel(v) } catch { fail() }
  return v
}

// Syntax validation only. Neither a parsed document nor a claimed GitHub ID proves authenticity.
export function parseMarketplaceCatalog(bytes: Uint8Array): MarketplaceCatalog {
  if (!(bytes instanceof Uint8Array) || bytes.length > marketplaceLimits.catalogBytes) fail('catalog-limit')
  let raw: unknown
  try {
    raw = parseExtensionJson(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
      marketplaceLimits.catalogBytes, 250_000)
  } catch { fail() }
  const root = fields(raw, ['schemaVersion', 'revision', 'issuedAt', 'expiresAt', 'entries', 'revocations'])
  if (root.schemaVersion !== 1) fail()
  const revision = integer(root.revision), issuedAt = integer(root.issuedAt), expiresAt = integer(root.expiresAt)
  if (expiresAt <= issuedAt || expiresAt - issuedAt > marketplaceLimits.maxValiditySeconds) fail()
  const ids = new Set<string>(), digests = new Set<string>(), assets = new Set<number>(), releasesSeen = new Set<number>()
  const publishers = new Map<string, Publisher>(), ownerNamespaces = new Map<number, string>(), logins = new Map<string, number>()
  const byDigest = new Map<string, ExtensionManifest>(), byVersion = new Map<string, string>()
  const entries = list(root.entries, marketplaceLimits.entries).map(value => {
    const e = fields(value, ['publisher', 'category', 'releases'])
    const p = fields(e.publisher, ['namespace', 'githubId', 'githubLogin'])
    const namespace = str(p.namespace, /^[a-z][a-z0-9-]{0,31}$/)
    const githubId = integer(p.githubId)
    const githubLogin = str(p.githubLogin, /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/)
    if (githubLogin.includes('--') || (namespace === 'idleproject') !== (githubId === 93786073)) fail('invalid-publisher')
    const prior = publishers.get(namespace)
    if ((prior && (prior.githubId !== githubId || prior.githubLogin !== githubLogin)) ||
        (ownerNamespaces.has(githubId) && ownerNamespaces.get(githubId) !== namespace) ||
        (logins.has(githubLogin) && logins.get(githubLogin) !== githubId)) fail('invalid-publisher')
    const publisher = Object.freeze({ namespace, githubId, githubLogin })
    publishers.set(namespace, publisher); ownerNamespaces.set(githubId, namespace); logins.set(githubLogin, githubId)
    const category = e.category as Category
    if (!marketplaceCategories.includes(category)) fail()
    const versions = new Set<string>()
    const releases = list(e.releases, marketplaceLimits.releasesPerEntry).map(item => {
      const r = fields(item, ['manifest', 'sha256', 'size', 'sourceCommit', 'releaseId', 'assetId'])
      let manifest: ExtensionManifest
      try { manifest = parseExtensionManifest(JSON.stringify(r.manifest)) } catch { fail() }
      if (manifest.id.split('.')[0] !== namespace) fail('invalid-publisher')
      // Current public community scope is declarative. Other capabilities require a separate provider review.
      if (manifest.permissions.some(p => p !== 'panel.render') || manifest.files.some(f => f.path === 'dashboard.json')) {
        if (namespace !== 'idleproject' || !dashboardManifestCompatible(manifest)) fail()
      }
      const sha256 = str(r.sha256, digestPattern)
      const size = integer(r.size, marketplaceLimits.packageBytes), sourceCommit = str(r.sourceCommit, /^[a-f0-9]{40}$/)
      const releaseId = integer(r.releaseId), assetId = integer(r.assetId)
      unique(versions, manifest.version); unique(digests, sha256); unique(assets, assetId); unique(releasesSeen, releaseId)
      byDigest.set(sha256, manifest); byVersion.set(manifest.id + '@' + manifest.version, sha256)
      return Object.freeze({ manifest, sha256, size, sourceCommit, releaseId, assetId })
    })
    const id = releases[0]?.manifest.id
    if (!id || releases.some(r => r.manifest.id !== id)) fail()
    unique(ids, id)
    return Object.freeze({ publisher, category, releases: Object.freeze(releases) })
  })
  const revoked = new Set<string>(), revokedVersions = new Set<string>()
  const revocations = list(root.revocations, marketplaceLimits.revocations).map(value => {
    const r = fields(value, ['id', 'version', 'sha256', 'reason'])
    const id = str(r.id, idPattern), ver = version(r.version), sha256 = str(r.sha256, digestPattern)
    if (r.reason !== 'security' && r.reason !== 'policy' && r.reason !== 'withdrawn') fail('invalid-revocation')
    const known = byDigest.get(sha256), knownDigest = byVersion.get(id + '@' + ver)
    if ((known && (known.id !== id || known.version !== ver)) || (knownDigest && knownDigest !== sha256)) fail('invalid-revocation')
    unique(revoked, sha256); unique(revokedVersions, id + '@' + ver)
    return Object.freeze({ id, version: ver, sha256, reason: r.reason })
  })
  return Object.freeze({ schemaVersion: 1, revision, issuedAt, expiresAt,
    entries: Object.freeze(entries), revocations: Object.freeze(revocations) })
}

// Call only after authenticating the original bytes. Persist the highest verified revision/digest separately in CM2.
export function catalogAcceptance(catalog: MarketplaceCatalog, sha256: string, now: number,
  previous?: Readonly<{ revision: number; sha256: string }>): 'fresh' | 'future' | 'expired' | 'rollback' | 'equivocation' {
  str(sha256, digestPattern); integer(now)
  if (previous) {
    integer(previous.revision); str(previous.sha256, digestPattern)
    if (catalog.revision < previous.revision) return 'rollback'
    if (catalog.revision === previous.revision && sha256 !== previous.sha256) return 'equivocation'
  }
  if (catalog.issuedAt - now > marketplaceLimits.futureSkewSeconds) return 'future'
  if (now >= catalog.expiresAt) return 'expired'
  return 'fresh'
}

// Stable releases only by default; a revoked digest remains blocked even if omitted by a later catalog.
export function selectCompatibleRelease(catalog: MarketplaceCatalog, id: string, host: string, installed?: string,
  knownRevoked: readonly string[] = []): MarketplaceRelease | null {
  const revoked = new Set([...knownRevoked, ...catalog.revocations.map(r => r.sha256)])
  let selected: MarketplaceRelease | null = null
  for (const release of catalog.entries.find(e => e.releases[0]?.manifest.id === id)?.releases ?? []) {
    const v = release.manifest.version
    if (revoked.has(release.sha256) || updateChannel(v) !== 'stable' || !extensionCompatible(release.manifest, host) ||
        (installed !== undefined && compareUpdateVersions(v, installed) <= 0)) continue
    if (!selected || compareUpdateVersions(v, selected.manifest.version) > 0) selected = release
  }
  return selected
}

export function marketplaceAsset(release: MarketplaceRelease): string {
  const id = str(release.manifest.id, idPattern), ver = version(release.manifest.version)
  return 'https://github.com/' + MARKETPLACE_REPOSITORY + '/releases/download/ext-' + id + '-v' + ver + '/' + id + '-' + ver + '.idleext'
}
