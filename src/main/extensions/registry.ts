import {localOnlyPolicy,type PackagePolicy,type PackageProvenance} from '@shared/marketplace/policy'
import { lstat, rm } from 'node:fs/promises'
import { parseStaticPanel, type StaticPanel } from '../../shared/extensions/center'
import { join } from 'node:path'
import { compareUpdateVersions } from '../../shared/updatePolicy'
import { extensionCompatible, extensionMatchesOrigin, isExtensionOrigin, parseExtensionJson, type ExtensionPermission } from '../../shared/extensions/manifest'
import { atomicWrite } from '../../shared/workspaceStore'
import { decodeUtf8, digestBytes, exactRecord, inspectLocalPackage, inspectPackageText, readRegularFile, type LocalPackage } from './localPackage'

import { dashboardManifestCompatible,parseDynamicDashboard,type DynamicDashboard } from '../../shared/extensions/dynamicDashboard'

export const REGISTRY_FILE = 'extensions.registry.json'
export const LEGACY_REVOCATIONS_FILE = 'extensions.revocations.json'
const MAX_PACKAGES = 16, MAX_CONSENTS = 256, MAX_REGISTRY_BYTES = 26 * 1024 * 1024
type Consent = { accountId: string; origin: string; permissions: ExtensionPermission[] }
type Installed = { pkg: LocalPackage; consents: Consent[]; source:PackageProvenance }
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
  const entries = raw.map((value):Installed => {
    const hasSource=!!value&&typeof value==='object'&&Object.hasOwn(value,'source')
    const entry = exactRecord(value, hasSource?['id','digest','package','consents','source']:['id','digest','package','consents'])
    const source=hasSource?entry.source:'local-unverified'
    if(source!=='local-unverified'&&source!=='marketplace-official'&&source!=='marketplace-community')throw Error('invalid provenance')
    if (typeof entry.package !== 'string' || !Array.isArray(entry.consents) || entry.consents.length > MAX_CONSENTS) throw new Error('invalid-registry')
    const pkg = inspectPackageText(entry.package)
    if (pkg.manifest.id !== entry.id || pkg.digest !== entry.digest || ids.has(pkg.manifest.id)) throw new Error('invalid-registry')
    ids.add(pkg.manifest.id)
    const consents = entry.consents.map(c => validateConsent(pkg, c))
    if (new Set(consents.map(c => c.accountId)).size !== consents.length) throw new Error('invalid-registry')
    return { pkg, consents, source }
  })
  validateCaps(entries)
  return entries
}
function encodeRegistry(entries: readonly Installed[]): Buffer {
  validateCaps(entries)
  const payload = JSON.stringify(entries.map(e => ({
    id: e.pkg.manifest.id, digest: e.pkg.digest, package: e.pkg.text, consents: e.consents,
    ...(e.source==='local-unverified'?{}:{source:e.source})
  })))
  const bytes = Buffer.from(JSON.stringify({ format: 1, payload, sha256: digestBytes(Buffer.from(payload)) }))
  if (bytes.length > MAX_REGISTRY_BYTES) throw new Error('registry-limit')
  return bytes
}

// Read the old format only; new Mod actions do not generate a legacy journal.
async function readLegacyRevocations(path: string): Promise<Set<string>> {
  const limit = 65_536
  try { await lstat(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Set()
    throw error
  }
  const envelope = exactRecord(parseExtensionJson(decodeUtf8(await readRegularFile(path, limit)), limit), ['format','payload','sha256'])
  if (envelope.format !== 1 || typeof envelope.payload !== 'string' ||
      digestBytes(Buffer.from(envelope.payload)) !== envelope.sha256) throw Error('Invalid legacy revocations')
  const raw = parseExtensionJson(envelope.payload, limit)
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_CONSENTS) throw Error('Invalid legacy revocations')
  const denied = new Set<string>()
  for (const value of raw) {
    const record = exactRecord(value, ['id','accountId'])
    if (typeof record.id !== 'string' || /^[a-z][a-z0-9-]{0,31}[.][a-z][a-z0-9-]{0,31}$/.exec(record.id)?.[0] !== record.id ||
        !uuid(record.accountId)) throw Error('Invalid legacy revocations')
    const key = record.id + ':' + record.accountId
    if (denied.has(key)) throw Error('Invalid legacy revocations')
    denied.add(key)
  }
  return denied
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
    private readonly resolveAccountOrigin: AccountOrigin, private entries: Installed[],private readonly policy:PackagePolicy) {}

  static async open(root: string, version: string, resolveAccountOrigin: AccountOrigin,policy:PackagePolicy=localOnlyPolicy): Promise<ExtensionRegistry> {
    const path = join(root, REGISTRY_FILE), journal = join(root, LEGACY_REVOCATIONS_FILE)
    const denied = await readLegacyRevocations(journal)
    try { await lstat(path) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !denied.size) return new ExtensionRegistry(path, version, resolveAccountOrigin, [],policy)
      throw error
    }
    let entries = decodeRegistry(await readRegularFile(path, MAX_REGISTRY_BYTES))
    if (denied.size) {
      entries = entries.map(e => ({...e, consents:e.consents.filter(c => !denied.has(e.pkg.manifest.id + ':' + c.accountId))}))
      await atomicWrite(path, encodeRegistry(entries))
      await rm(journal)
    }
    return new ExtensionRegistry(path, version, resolveAccountOrigin, entries,policy)
  }

  private find(id: string): Installed | undefined { return this.entries.find(e => e.pkg.manifest.id === id) }
  private require(id: string, digest?: string): Installed {
    const entry = this.find(id)
    if (!entry || (digest !== undefined && entry.pkg.digest !== digest)) throw new Error('stale-extension')
    return entry
  }
  private replace(entry: Installed, consents: Consent[]): Installed[] {
    return this.entries.map(e => e === entry ? { ...e, consents } : e)
  }
  private change(build: () => Installed[] | Promise<Installed[]>,guard:()=>boolean=()=>true): Promise<void> {
    // Invalidate active leases synchronously, including while the write is pending.
    this.revision++
    this.pendingChanges++
    const task = this.tail.then(async () => {
      const next = await build()
      if(!guard())throw Error('stale authorization')
      await atomicWrite(this.path, encodeRegistry(next))
      this.entries = next
    }).finally(() => { this.pendingChanges-- })
    this.tail = task.catch(() => undefined)
    return task
  }
  list() {
    return this.entries.map(({ pkg, consents,source }) => ({
      manifest: pkg.manifest, digest: pkg.digest, compatible: extensionCompatible(pkg.manifest, this.version),
      provenance:source, blocked:!this.policy(pkg,source,'runtime'), consents: structuredClone(consents)
    }))
  }
  /** Only known public package identities, without inspecting or copying account consents. */
  supportPublicExtensions():{id:string;version:string}[]{
    return this.entries.filter(({pkg,source})=>source!=='local-unverified'&&this.policy(pkg,source,'enable'))
      .map(({pkg})=>({id:pkg.manifest.id,version:pkg.manifest.version}))
      .sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).slice(0,20)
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
  async review(path: string) {
    const pkg=await inspectLocalPackage(path,this.version)
    if(!this.policy(pkg,'local-unverified','install'))throw Error('package blocked')
    return this.reviewPackage(pkg)
  }
  reviewMarketplace(pkg:LocalPackage){return this.reviewPackage(inspectPackageText(pkg.text,this.version))}
  installMarketplace(pkg:LocalPackage,approval:Approval,source:Exclude<PackageProvenance,'local-unverified'>,active:()=>boolean):Promise<void>{
    const captured=inspectPackageText(pkg.text,this.version)
    const guard=()=>active()&&this.policy(captured,source,'install')
    const {digest,previousDigest}=approval
    return this.change(()=>{
      if(!guard())throw Error('marketplace blocked')
      const review=this.reviewPackage(captured)
      if(digest!==review.digest||previousDigest!==review.previousDigest)throw Error('stale-review')
      return [...this.entries.filter(e=>e.pkg.manifest.id!==captured.manifest.id),{pkg:captured,consents:[],source}]
    },guard)
  }
  install(path: string, approval: Approval): Promise<void> {
    const { digest, previousDigest } = approval
    let captured:LocalPackage|null=null
    return this.change(async () => {
      const pkg = captured=await inspectLocalPackage(path, this.version)
      if(!this.policy(pkg,'local-unverified','install'))throw Error('package blocked')
      const review = this.reviewPackage(pkg)
      if (digest !== review.digest || previousDigest !== review.previousDigest) throw new Error('stale-review')
      // Upgrade clears ALL consent, even if permission names are unchanged.
      return [...this.entries.filter(e => e.pkg.manifest.id !== pkg.manifest.id), { pkg, consents: [],source:'local-unverified' }]
    },()=>!!captured&&this.policy(captured,'local-unverified','install'))
  }
  enable(id: string, accountId: string, origin: string, requested: readonly ExtensionPermission[], digest: string): Promise<void> {
    const captured = Array.isArray(requested) ? [...requested] : requested
    return this.change(() => {
      if (typeof digest !== 'string') throw new Error('stale-extension')
      const e = this.require(id, digest)
      if (!this.policy(e.pkg,e.source,'enable') || !extensionCompatible(e.pkg.manifest, this.version) || this.resolveAccountOrigin(accountId) !== origin) throw new Error('incompatible-account')
      const consent = validateConsent(e.pkg, { accountId, origin, permissions: captured })
      return this.replace(e, [...e.consents.filter(c => c.accountId !== accountId), consent])
    },()=>{const e=this.find(id);return !!e&&e.pkg.digest===digest&&this.resolveAccountOrigin(accountId)===origin&&this.policy(e.pkg,e.source,'enable')})
  }
  consent(id: string, accountId: string): Consent | null {
    const e = this.find(id)
    if (!e || !this.policy(e.pkg,e.source,'runtime') || !extensionCompatible(e.pkg.manifest, this.version)) return null
    const c = e.consents.find(c => c.accountId === accountId)
    return c && this.resolveAccountOrigin(accountId) === c.origin ? structuredClone(c) : null
  }
  // Fixed resource path, validated installed bytes; no arbitrary file or renderer path.
  panel(id: string, digest: string) {
    const e = this.require(id, digest)
    if (!this.policy(e.pkg,e.source,'runtime') || !e.pkg.manifest.permissions.includes('panel.render') || !e.pkg.manifest.files.some(f => f.path === 'panel.json')) return null
    if (this.panels.has(e.pkg)) return this.panels.get(e.pkg) ?? null
    const raw = exactRecord(parseExtensionJson(e.pkg.text, 1_500_000), ['format', 'entries'])
    const entry = (raw.entries as {path:string;base64:string}[]).find(f => f.path === 'panel.json')
    const panel = entry ? parseStaticPanel(decodeUtf8(Buffer.from(entry.base64, 'base64'))) : null
    this.panels.set(e.pkg, panel)
    return panel
  }
  dashboard(id:string,digest:string):DynamicDashboard|null{
    const e=this.require(id,digest)
    if(!this.policy(e.pkg,e.source,'runtime')||!extensionCompatible(e.pkg.manifest,this.version)||!dashboardManifestCompatible(e.pkg.manifest))return null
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
    return this.change(() => this.entries.map(e => ({ ...e, consents: e.consents.filter(c => c.accountId !== accountId) })))
  }
  revokeAll(): Promise<void> {
    return this.change(() => this.entries.map(e => ({ ...e, consents: [] })))
  }
  uninstall(id: string, digest: string): Promise<void> {
    return this.change(() => {
      if (typeof digest !== 'string') throw new Error('stale-extension')
      const e = this.require(id, digest)
      return this.entries.filter(entry => entry !== e)
    })
  }
}
