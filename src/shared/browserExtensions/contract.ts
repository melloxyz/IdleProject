import { hasControlCharacters, isSafeId } from '../security'
// Bounded, duplicate-key rejecting JSON parser. Pure utility only: no Mods state/runtime.
import { parseExtensionJson } from '../extensions/manifest'

export const browserExtensionLimits = Object.freeze({
  manifestBytes: 64 * 1024, fileBytes: 2 * 1024 * 1024, decodedBytes: 8 * 1024 * 1024,
  bundleBytes: 12 * 1024 * 1024, files: 512, pathChars: 160, contentScripts: 32
})
export class BrowserExtensionError extends Error {
  constructor(readonly code: 'invalid-contract' | 'invalid-version' | 'invalid-scope' | 'invalid-manifest' | 'invalid-disclosure' | 'invalid-command') {
    super(code)
    this.name = 'BrowserExtensionError'
  }
}
const fail = (code: BrowserExtensionError['code'] = 'invalid-contract'): never => { throw new BrowserExtensionError(code) }
const own = (value: object, key: string): boolean => Object.hasOwn(value, key)
function fields(value: unknown, required: readonly string[], optional: readonly string[] = [], code: BrowserExtensionError['code'] = 'invalid-contract'): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail(code)
  const item = value as Record<string, unknown>
  if (required.some(key => !own(item, key)) || Object.keys(item).some(key => !required.includes(key) && !optional.includes(key))) return fail(code)
  return item
}
const boundedText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max && value.trim() === value && !hasControlCharacters(value)
export const isBrowserExtensionId = (value: unknown): value is string => typeof value === 'string' && /^[a-p]{32}$/.test(value)
export const isBrowserAccountId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
export const isBrowserDigest = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const integer = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max

function versionParts(value: unknown): number[] {
  if (typeof value !== 'string' || value.length > 23 || !/^(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){0,3}$/.test(value)) return fail('invalid-version')
  const parts = value.split('.').map(Number)
  if (parts.some(n => n > 65535) || !parts.some(n => n !== 0)) return fail('invalid-version')
  return parts
}
export function compareVersions(left: string, right: string): -1 | 0 | 1 {
  const a = versionParts(left), b = versionParts(right)
  for (let i = 0; i < 4; i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

export type BrowserScope = Readonly<{ origin: string; paths: readonly string[] }>
function parseWeb(value: unknown): URL | null {
  if (!boundedText(value, 8192) || value.includes('\\') || !/^https?:\/\/[^/?#]+(?:[/?#]|$)/.test(value)) return null
  try {
    const u = new URL(value)
    if (u.username || u.password || !u.hostname || u.hostname.endsWith('.')) return null
    // Reject path normalization ambiguities which can bypass a pathname prefix.
    const raw = /^https?:\/\/[^/?#]+([^?#]*)/.exec(value)?.[1] ?? ''
    if (/(?:^|\/)\.{1,2}(?:\/|$)|%(?:2e|2f|5c|00)/i.test(raw)) return null
    return u
  } catch { return null }
}
function canonicalOrigin(value: unknown, allowLoopback: boolean): string {
  const u = parseWeb(value)
  if (!u || u.origin !== value) return fail('invalid-scope')
  if (u.protocol === 'https:' && !u.port && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(u.hostname) &&
    !/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) return u.origin
  if (allowLoopback && u.protocol === 'http:' && u.hostname === '127.0.0.1' && u.port) return u.origin
  return fail('invalid-scope')
}
function validRoute(value: unknown): value is string {
  if (!boundedText(value, 160) || !/^\/(?:[a-zA-Z0-9_.~-]+\/)*(?:[a-zA-Z0-9_.~-]+|\*)?$/.test(value)) return false
  return !value.split('/').some(part => part === '.' || part === '..')
}
export function parseScope(value: unknown, allowLoopback = false): BrowserScope {
  const item = fields(value, ['origin', 'paths'], [], 'invalid-scope')
  const origin = canonicalOrigin(item.origin, allowLoopback)
  if (!Array.isArray(item.paths) || item.paths.length < 1 || item.paths.length > 16 ||
      !item.paths.every(validRoute) || new Set(item.paths).size !== item.paths.length) return fail('invalid-scope')
  return Object.freeze({ origin, paths: Object.freeze([...item.paths].sort()) })
}
function routeIncludes(pattern: string, pathname: string): boolean {
  return pattern.endsWith('*') ? pathname.startsWith(pattern.slice(0, -1)) : pathname === pattern
}
export function matchesScope(scope: BrowserScope, value: unknown): boolean {
  const u = parseWeb(value)
  return Boolean(u && u.origin === scope.origin && scope.paths.some(path => routeIncludes(path, u.pathname)))
}
export type BrowserAccountIdentity = Readonly<{id: string; tabId: string; homeUrl: string}>
export type BrowserTabIdentity = Readonly<{id: string; baseUrl: string}>
export function accountBelongsToScope(scope: BrowserScope, account: BrowserAccountIdentity, tab: BrowserTabIdentity): boolean {
  return isBrowserAccountId(account.id) && isSafeId(account.tabId) && account.tabId === tab.id &&
    parseWeb(account.homeUrl)?.origin === scope.origin && parseWeb(tab.baseUrl)?.origin === scope.origin
}
export function accountEligible(scope: BrowserScope, account: BrowserAccountIdentity, tab: BrowserTabIdentity, liveUrl: string): boolean {
  return accountBelongsToScope(scope, account, tab) && matchesScope(scope,liveUrl)
}

const allowedExtensions = /\.(?:js|mjs|css|json|html|txt|png|jpe?g|gif|webp|svg|ico|woff2?)$/i
export function safePackagePath(value: unknown): value is string {
  if (!boundedText(value, browserExtensionLimits.pathChars) || !allowedExtensions.test(value)) return false
  return value.split('/').every(part => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,63}$/.test(part) && !part.endsWith('.') &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part))
}
function pathList(value: unknown, suffix: RegExp): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > browserExtensionLimits.files ||
      !value.every(path => safePackagePath(path) && suffix.test(path)) || new Set(value.map(path => path.toLowerCase())).size !== value.length) return fail('invalid-manifest')
  return [...value]
}
function base64Key(value: unknown): value is string {
  if (!boundedText(value, 8192) || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return false
  try { return btoa(atob(value)) === value } catch { return false }
}
export type BrowserManifest = Readonly<{ version: string; key: string; permissions: readonly ('storage')[]; files: readonly string[]; scriptPolicy: readonly string[] }>
export function parseManifest(text: string, scope: BrowserScope): BrowserManifest {
  let raw: unknown
  try { raw = parseExtensionJson(text, browserExtensionLimits.manifestBytes, 12_000) } catch { return fail('invalid-manifest') }
  const item = fields(raw, ['manifest_version', 'name', 'version', 'key', 'content_scripts'],
    ['description', 'short_name', 'version_name', 'permissions', 'icons', 'update_url'], 'invalid-manifest')
  if (item.manifest_version !== 3 || !boundedText(item.name, 128) || !base64Key(item.key)) return fail('invalid-manifest')
  if (typeof item.version !== 'string') return fail('invalid-version')
  versionParts(item.version)
  for (const field of ['description', 'short_name', 'version_name']) {
    if (own(item, field) && !boundedText(item[field], 512)) return fail('invalid-manifest')
  }
  // Recognize official Store metadata only. It is not an updater transport.
  if (own(item, 'update_url') && item.update_url !== 'https://clients2.google.com/service/update2/crx') return fail('invalid-manifest')
  const permissions = own(item, 'permissions') ? item.permissions : []
  if (!Array.isArray(permissions) || permissions.length > 1 || !permissions.every(p => p === 'storage')) return fail('invalid-manifest')
  if (!Array.isArray(item.content_scripts) || item.content_scripts.length < 1 || item.content_scripts.length > browserExtensionLimits.contentScripts) return fail('invalid-manifest')
  const files = new Map<string, string>()
  const scriptPolicy = new Set<string>()
  function add(path: string) {
    const prior = files.get(path.toLowerCase())
    if (prior && prior !== path) return fail('invalid-manifest')
    files.set(path.toLowerCase(), path)
    if (files.size > browserExtensionLimits.files) return fail('invalid-manifest')
  }
  // Chromium match-pattern host does not include a port. Loopback is fixture-only
  // and the caller must still enforce the exact live origin/port.
  const origin = new URL(scope.origin)
  const matchOrigin = origin.protocol + '//' + origin.hostname
  for (const entry of item.content_scripts) {
    const script = fields(entry, ['matches'], ['js', 'css', 'world', 'run_at', 'all_frames', 'match_about_blank', 'match_origin_as_fallback'], 'invalid-manifest')
    if (!Array.isArray(script.matches) || script.matches.length < 1 || script.matches.length > 16 ||
        !script.matches.every(match => typeof match === 'string' && scope.paths.some(path => match === matchOrigin + path)) ||
        new Set(script.matches).size !== script.matches.length) return fail('invalid-manifest')
    for (const field of ['all_frames', 'match_about_blank', 'match_origin_as_fallback']) {
      if (own(script, field) && script[field] !== false) return fail('invalid-manifest')
    }
    if (own(script, 'world') && script.world !== 'MAIN' && script.world !== 'ISOLATED') return fail('invalid-manifest')
    if (own(script, 'run_at') && script.run_at !== 'document_start' && script.run_at !== 'document_idle') return fail('invalid-manifest')
    if (!own(script, 'js') && !own(script, 'css')) return fail('invalid-manifest')
    if (own(script, 'js')) pathList(script.js, /\.js$/i).forEach(add)
    if (own(script, 'css')) pathList(script.css, /\.css$/i).forEach(add)
    for (const match of script.matches) {
      if (own(script, 'js')) scriptPolicy.add(JSON.stringify([match, 'js', script.world ?? 'ISOLATED', script.run_at ?? 'document_idle']))
      if (own(script, 'css')) scriptPolicy.add(JSON.stringify([match, 'css']))
    }
  }
  if (own(item, 'icons')) {
    if (typeof item.icons !== 'object' || item.icons === null || Array.isArray(item.icons)) return fail('invalid-manifest')
    const entries = Object.entries(item.icons)
    if (entries.length < 1 || entries.length > 16) return fail('invalid-manifest')
    for (const [size, path] of entries) {
      if (!/^[1-9][0-9]{0,3}$/.test(size) || !safePackagePath(path) || !/\.(?:png|jpe?g|webp|ico)$/i.test(path)) return fail('invalid-manifest')
      add(path)
    }
  }
  return Object.freeze({version: item.version, key: item.key, permissions: Object.freeze([...permissions] as 'storage'[]), files: Object.freeze([...files.values()].sort()), scriptPolicy: Object.freeze([...scriptPolicy].sort())})
}

export type TelemetryTransfer = Readonly<{endpoint: string; categories: readonly string[]; purpose?: string}>
export type BrowserDisclosure = Readonly<{status: 'identified' | 'none-identified' | 'unknown'; transfers: readonly TelemetryTransfer[]}>
export function parseDisclosure(value: unknown, allowLoopback=false): BrowserDisclosure {
  const item = fields(value, ['status', 'transfers'], [], 'invalid-disclosure')
  const status = item.status
  if (status !== 'identified' && status !== 'none-identified' && status !== 'unknown') return fail('invalid-disclosure')
  if (!Array.isArray(item.transfers) || item.transfers.length > 32 ||
      (status === 'identified' && item.transfers.length === 0) || (status === 'none-identified' && item.transfers.length !== 0)) return fail('invalid-disclosure')
  const endpoints = new Set<string>()
  const transfers = item.transfers.map(value => {
    const entry = fields(value, ['endpoint', 'categories'], ['purpose'], 'invalid-disclosure')
    const u = parseWeb(entry.endpoint)
    if (!u || (u.protocol !== 'https:' && !(allowLoopback&&u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.port)) || u.search || u.hash || u.href !== entry.endpoint || u.href.length > 512 ||
        endpoints.has(u.href)) return fail('invalid-disclosure')
    endpoints.add(u.href)
    if (!Array.isArray(entry.categories) || entry.categories.length < 1 || entry.categories.length > 24 ||
        !entry.categories.every(category => boundedText(category, 160)) ||
        new Set(entry.categories).size !== entry.categories.length) return fail('invalid-disclosure')
    const categories = Object.freeze([...entry.categories].sort()) as readonly string[]
    if (own(entry, 'purpose') && !boundedText(entry.purpose, 256)) return fail('invalid-disclosure')
    return Object.freeze({endpoint: u.href, categories, ...(typeof entry.purpose === 'string' ? {purpose: entry.purpose} : {})})
  }).sort((a,b) => a.endpoint < b.endpoint ? -1 : a.endpoint > b.endpoint ? 1 : 0)
  return Object.freeze({status, transfers: Object.freeze(transfers)})
}
export function disclosureChanged(previous: BrowserDisclosure, next: BrowserDisclosure): boolean {
  return JSON.stringify(parseDisclosure(previous)) !== JSON.stringify(parseDisclosure(next))
}
export type BrowserDescriptor = Readonly<{
  id: string; gameId: string; scope: BrowserScope; version: string; digest: string; bytes: number;
  engineMajor: number; policyDigest: string; disclosure: BrowserDisclosure;
}>
export function parseDescriptor(value: unknown, allowLoopback = false): BrowserDescriptor {
  const item = fields(value, ['id','gameId','scope','version','digest','bytes','engineMajor','policyDigest','disclosure'])
  if (!isBrowserExtensionId(item.id) || !isSafeId(item.gameId) || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(item.gameId) ||
    typeof item.version !== 'string' || !isBrowserDigest(item.digest) ||
    !integer(item.bytes, 1, browserExtensionLimits.bundleBytes) || !integer(item.engineMajor, 1, 999) ||
    !isBrowserDigest(item.policyDigest)) return fail()
  versionParts(item.version)
  return Object.freeze({id: item.id, gameId: item.gameId, scope: parseScope(item.scope, allowLoopback), version: item.version,
    digest: item.digest, bytes: item.bytes, engineMajor: item.engineMajor, policyDigest: item.policyDigest, disclosure: parseDisclosure(item.disclosure,allowLoopback)})
}

export type BrowserNativeState = 'inactive' | 'pending' | 'active' | 'reload-needed' | 'blocked' | 'error'
export type BrowserEffectiveStatus = BrowserNativeState | 'not-installed' | 'global-off' | 'account-off' | 'outside-game' | 'review-required'
export function effectiveStatus(state: Readonly<{
  installed: boolean; globalEnabled: boolean; accountEnabled: boolean; eligible: boolean; running: boolean;
  approvedPolicyDigest: string | null; policyDigest: string; native: BrowserNativeState;
}>): BrowserEffectiveStatus {
  if (!state.installed) return 'not-installed'
  if (!state.globalEnabled) return 'global-off'
  if (!state.accountEnabled) return 'account-off'
  if (!isBrowserDigest(state.policyDigest) || state.approvedPolicyDigest !== state.policyDigest) return 'review-required'
  if (!state.eligible) return 'outside-game'
  if (!state.running) return 'pending'
  return state.native
}

// Main-owned reviewed metadata and preferences only; no package paths, keys,
// session objects or raw game data cross the independent IPC boundary.
export type BrowserEntryStatus = Readonly<{descriptor:BrowserDescriptor;globalEnabled:boolean;reviewed:boolean;stagedVersion:string|null;
  grants:readonly Readonly<{accountId:string;policyDigest:string;native:BrowserNativeState}>[]}>
export type BrowserCommandResult = Readonly<{status:'unconfigured';entries:readonly []}>|
  Readonly<{status:'ok'|'busy'|'error'|'blocked';entries:readonly BrowserEntryStatus[]}>
export type BrowserCommand =
  | Readonly<{kind: 'list'}>
  | Readonly<{kind: 'checkUpdates'}>
  | Readonly<{kind: 'install' | 'uninstall'; id: string}>
  | Readonly<{kind: 'setGlobal'; id: string; enabled: boolean}>
  | Readonly<{kind: 'setAccount'; id: string; accountId: string; enabled: false}>
  | Readonly<{kind: 'setAccount'; id: string; accountId: string; enabled: true; acknowledgedPolicyDigest: string}>
export function parseCommand(value: unknown): BrowserCommand {
  const code = 'invalid-command'
  if (typeof value !== 'object' || value === null || Array.isArray(value) || !own(value, 'kind')) return fail(code)
  const input = value as Record<string, unknown>
  switch (input.kind) {
    case 'list': case 'checkUpdates':
      fields(input, ['kind'], [], code)
      return {kind: input.kind}
    case 'install': case 'uninstall':
      fields(input, ['kind', 'id'], [], code)
      if (!isBrowserExtensionId(input.id)) return fail(code)
      return {kind: input.kind, id: input.id}
    case 'setGlobal':
      fields(input, ['kind', 'id', 'enabled'], [], code)
      if (!isBrowserExtensionId(input.id) || typeof input.enabled !== 'boolean') return fail(code)
      return {kind: input.kind, id: input.id, enabled: input.enabled}
    case 'setAccount':
      fields(input, ['kind', 'id', 'accountId', 'enabled', ...(input.enabled === true ? ['acknowledgedPolicyDigest'] : [])], [], code)
      if (!isBrowserExtensionId(input.id) || !isBrowserAccountId(input.accountId) || typeof input.enabled !== 'boolean') return fail(code)
      if (input.enabled) {
        if (!isBrowserDigest(input.acknowledgedPolicyDigest)) return fail(code)
        return {kind: input.kind, id: input.id, accountId: input.accountId, enabled: true, acknowledgedPolicyDigest: input.acknowledgedPolicyDigest}
      }
      return {kind: input.kind, id: input.id, accountId: input.accountId, enabled: false}
    default: return fail(code)
  }
}
