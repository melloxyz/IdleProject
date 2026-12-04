import { lstat } from 'node:fs/promises'
import { parseStaticPanel, type StaticPanel } from '../../shared/extensions/center'
import { join } from 'node:path'
import { compareUpdateVersions } from '../../shared/updatePolicy'
import { extensionCompatible, extensionMatchesOrigin, isExtensionOrigin, parseExtensionJson, type ExtensionPermission } from '../../shared/extensions/manifest'
import { atomicWrite } from '../../shared/workspaceStore'
import { decodeUtf8, digestBytes, exactRecord, inspectLocalPackage, inspectPackageText, readRegularFile, type LocalPackage } from './localPackage'

import { dashboardManifestCompatible,parseDynamicDashboard,type DynamicDashboard } from '../../shared/extensions/dynamicDashboard'

export const REGISTRY_FILE = 'extensions.registry.json'
const MAX_PACKAGES = 16, MAX_CONSENTS = 256, MAX_REGISTRY_BYTES = 26 * 1024 * 1024
type Consent = { accountId: string; origin: string; permissions: ExtensionPermission[] }
type Installed = { pkg: LocalPackage; consents: Consent[] }
type Approval = { digest: string; previousDigest: string | null }
type AccountOrigin = (id: string) => string | undefined
const uuid = (id: unknown): id is string => typeof id === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.exec(id)?.[0] === id
function permissions(pkg: LocalPackage, value: unknown): ExtensionPermission[] {
  if (!Array.isArray(value) || value.length > pkg.manifest.permissions.length ||
      !value.every(p => pkg.manifest.permissions.includes(p as ExtensionPermission)) ||
      new Set(value).size !== value.length) throw new Error('invalid-permissions')
  return pkg.manifest.permissions.filter(p => value.includes(p))
}
function validateConsent(pkg: LocalPackage, value: unknown): Consent {
  const c = exactRecord(value, ['accountId', 'origin', 'permissions'])
  if (!uuid(c.accountId) || !isExtensionOrigin(c.origin) || !extensionMatchesOrigin(pkg.manifest, c.origin)) throw new Error('invalid-account-scope')
  return { accountId: c.accountId, origin: c.origin, permissions: permissions(pkg, c.permissions) }
}
function validateCaps(entries: readonly Installed[]) {
  if (entries.length > MAX_PACKAGES || entries.reduce((n, e) => n + e.consents.length, 0) > MAX_CONSENTS) throw new Error('registry-limit')
}
function decodeRegistry(bytes: Buffer): Installed[] {
  const envelope = exactRecord(parseExtensionJson(decodeUtf8(bytes), MAX_REGISTRY_BYTES), ['format', 'payload', 'sha256'])
  if (envelope.format !== 1 || typeof envelope.payload !== 'string' ||
      digestBytes(Buffer.from(envelope.payload)) !== envelope.sha256) throw new Error('invalid-registry')
  const raw = parseExtensionJson(envelope.payload, MAX_REGISTRY_BYTES)
  if (!Array.isArray(raw) || raw.length > MAX_PACKAGES) throw new Error('invalid-registry')
  const ids = new Set<string>()
  const entries = raw.map(value => {
    const entry = exactRecord(value, ['id', 'digest', 'package', 'consents'])
    if (typeof entry.package !== 'string' || !Array.isArray(entry.consents) || entry.consents.length > MAX_CONSENTS) throw new Error('invalid-registry')
    const pkg = inspectPackageText(entry.package)
    if (pkg.manifest.id !== entry.id || pkg.digest !== entry.digest || ids.has(pkg.manifest.id)) throw new Error('invalid-registry')
    ids.add(pkg.manifest.id)
    const consents = entry.consents.map(c => validateConsent(pkg, c))
    if (new Set(consents.map(c => c.accountId)).size !== consents.length) throw new Error('invalid-registry')
    return { pkg, consents }
  })
  validateCaps(entries)
  return entries
}
function encodeRegistry(entries: readonly Installed[]): Buffer {
  validateCaps(entries)
  const payload = JSON.stringify(entries.map(e => ({
    id: e.pkg.manifest.id, digest: e.pkg.digest, package: e.pkg.text, consents: e.consents
  })))
  const bytes = Buffer.from(JSON.stringify({ format: 1, payload, sha256: digestBytes(Buffer.from(payload)) }))
  if (bytes.length > MAX_REGISTRY_BYTES) throw new Error('registry-limit')
  return bytes
}

// Main-owned local service; only one live writer per trusted profile. Not IPC.
// Persisted consent is configuration intent, NEVER a runtime capability grant.
export class ExtensionRegistry {
  private tail: Promise<void> = Promise.resolve()
  private readonly panels = new WeakMap<LocalPackage, StaticPanel | null>()
  private readonly dashboards=new WeakMap<LocalPackage,DynamicDashboard|null>()
  private revision = 1
  private pendingChanges = 0
  private constructor(private readonly path: string, private readonly version: string,
    private readonly resolveAccountOrigin: AccountOrigin, private entries: Installed[]) {}

  static async open(root: string, version: string, resolveAccountOrigin: AccountOrigin): Promise<ExtensionRegistry> {
    const path = join(root, REGISTRY_FILE)
    try { await lstat(path) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new ExtensionRegistry(path, version, resolveAccountOrigin, [])
      throw error
    }
    return new ExtensionRegistry(path, version, resolveAccountOrigin, decodeRegistry(await readRegularFile(path, MAX_REGISTRY_BYTES)))
  }

  private find(id: string): Installed | undefined { return this.entries.find(e => e.pkg.manifest.id === id) }
  private require(id: string, digest?: string): Installed {
    const entry = this.find(id)
    if (!entry || (digest !== undefined && entry.pkg.digest !== digest)) throw new Error('stale-extension')
    return entry
  }
  private replace(entry: Installed, consents: Consent[]): Installed[] {
    return this.entries.map(e => e === entry ? { pkg: e.pkg, consents } : e)
  }
  private change(build: () => Installed[] | Promise<Installed[]>): Promise<void> {
    // Invalidate active leases synchronously, including while the write is pending.
    this.revision++
    this.pendingChanges++
    const task = this.tail.then(async () => {
      const next = await build()
      await atomicWrite(this.path, encodeRegistry(next))
      this.entries = next
    }).finally(() => { this.pendingChanges-- })
    this.tail = task.catch(() => undefined)
    return task
  }
  list() {
    return this.entries.map(({ pkg, consents }) => ({
      manifest: pkg.manifest, digest: pkg.digest, compatible: extensionCompatible(pkg.manifest, this.version),
      provenance: 'local-unverified' as const, consents: structuredClone(consents)
    }))
  }
  private reviewPackage(pkg: LocalPackage) {
    const previous = this.find(pkg.manifest.id)?.pkg
    if (previous && compareUpdateVersions(pkg.manifest.version, previous.manifest.version) <= 0) throw new Error('duplicate-or-downgrade')
    return {
      manifest: pkg.manifest, digest: pkg.digest, previousDigest: previous?.digest ?? null,
      provenance: 'local-unverified' as const,
      addedPermissions: pkg.manifest.permissions.filter(p => !previous?.manifest.permissions.includes(p)),
      previousManifest: previous?.manifest ?? null
    }
  }
  async review(path: string) { return this.reviewPackage(await inspectLocalPackage(path, this.version)) }
  install(path: string, approval: Approval): Promise<void> {
    const { digest, previousDigest } = approval
    return this.change(async () => {
      const pkg = await inspectLocalPackage(path, this.version)
      const review = this.reviewPackage(pkg)
      if (digest !== review.digest || previousDigest !== review.previousDigest) throw new Error('stale-review')
      // Upgrade clears ALL consent, even if permission names are unchanged.
      return [...this.entries.filter(e => e.pkg.manifest.id !== pkg.manifest.id), { pkg, consents: [] }]
    })
  }
  enable(id: string, accountId: string, origin: string, requested: readonly ExtensionPermission[], digest: string): Promise<void> {
    const captured = Array.isArray(requested) ? [...requested] : requested
    return this.change(() => {
      if (typeof digest !== 'string') throw new Error('stale-extension')
      const e = this.require(id, digest)
      if (!extensionCompatible(e.pkg.manifest, this.version) || this.resolveAccountOrigin(accountId) !== origin) throw new Error('incompatible-account')
      const consent = validateConsent(e.pkg, { accountId, origin, permissions: captured })
      return this.replace(e, [...e.consents.filter(c => c.accountId !== accountId), consent])
    })
  }
  consent(id: string, accountId: string): Consent | null {
    const e = this.find(id)
    if (!e || !extensionCompatible(e.pkg.manifest, this.version)) return null
    const c = e.consents.find(c => c.accountId === accountId)
    return c && this.resolveAccountOrigin(accountId) === c.origin ? structuredClone(c) : null
  }
  // Fixed resource path, validated installed bytes; no arbitrary file or renderer path.
  panel(id: string, digest: string) {
    const e = this.require(id, digest)
    if (!e.pkg.manifest.permissions.includes('panel.render') || !e.pkg.manifest.files.some(f => f.path === 'panel.json')) return null
    if (this.panels.has(e.pkg)) return this.panels.get(e.pkg) ?? null
    const raw = exactRecord(parseExtensionJson(e.pkg.text, 1_500_000), ['format', 'entries'])
    const entry = (raw.entries as {path:string;base64:string}[]).find(f => f.path === 'panel.json')
    const panel = entry ? parseStaticPanel(decodeUtf8(Buffer.from(entry.base64, 'base64'))) : null
    this.panels.set(e.pkg, panel)
    return panel
  }
  dashboard(id:string,digest:string):DynamicDashboard|null{
    const e=this.require(id,digest)
    if(!extensionCompatible(e.pkg.manifest,this.version)||!dashboardManifestCompatible(e.pkg.manifest))return null
    if(this.dashboards.has(e.pkg))return this.dashboards.get(e.pkg)??null
    const raw=exactRecord(parseExtensionJson(e.pkg.text,1_500_000),['format','entries'])
    const entry=(raw.entries as {path:string;base64:string}[]).find(f=>f.path==='dashboard.json')
    const dashboard=entry?parseDynamicDashboard(decodeUtf8(Buffer.from(entry.base64,'base64'))):null
    this.dashboards.set(e.pkg,dashboard);return dashboard
  }
  // A main-only authority snapshot, never an authorization by itself.
  authority(id: string, accountId: string) {
    if (this.pendingChanges) return null
    const e = this.find(id), consent = this.consent(id, accountId)
    return e && consent ? Object.freeze({ digest: e.pkg.digest, origin: consent.origin,
      revision: this.revision, permissions: Object.freeze(consent.permissions) }) : null
  }
  disable(id: string, accountId: string): Promise<void> {
    return this.change(() => {
      const e = this.require(id)
      return this.replace(e, e.consents.filter(c => c.accountId !== accountId))
    })
  }
  revokeAccount(accountId: string): Promise<void> {
    return this.change(() => this.entries.map(e => ({ pkg: e.pkg, consents: e.consents.filter(c => c.accountId !== accountId) })))
  }
  revokeAll(): Promise<void> {
    return this.change(() => this.entries.map(e => ({ pkg: e.pkg, consents: [] })))
  }
  uninstall(id: string, digest: string): Promise<void> {
    return this.change(() => {
      if (typeof digest !== 'string') throw new Error('stale-extension')
      const e = this.require(id, digest)
      return this.entries.filter(entry => entry !== e)
    })
  }
}
