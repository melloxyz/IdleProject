import { compareUpdateVersions, updateChannel } from '../updatePolicy'

export const extensionLimits = Object.freeze({
  manifestBytes: 64 * 1024, resourceBytes: 256 * 1024, packageBytes: 1024 * 1024,
  files: 32, origins: 16, jsonDepth: 32, jsonTokens: 40_000
})
export const extensionPermissions = ['game.state.read', 'panel.render', 'storage.local'] as const
export type ExtensionPermission = typeof extensionPermissions[number]
export type ExtensionErrorCode = 'invalid-json' | 'invalid-manifest' | 'invalid-path' | 'limit' |
  'incompatible' | 'invalid-inventory' | 'integrity'
export class ExtensionValidationError extends Error {
  constructor(readonly code: ExtensionErrorCode) {
    super(code)
    this.name = 'ExtensionValidationError'
  }
}
export function rejectExtension(code: ExtensionErrorCode): never {
  throw new ExtensionValidationError(code)
}
type Locale = 'en' | 'pt' | 'es' | 'zh-Hans'
type LocalizedText = Readonly<{ en: string } & Partial<Record<Locale, string>>>
export type ExtensionFile = Readonly<{ path: string; size: number; sha256: string }>
export type ExtensionManifest = Readonly<{
  schemaVersion: 1; id: string; version: string; engine: string
  name: LocalizedText; description: LocalizedText
  scope: Readonly<{ kind: 'universal' } | { kind: 'game'; origins: readonly string[] }>
  permissions: readonly ExtensionPermission[]; files: readonly ExtensionFile[]
}>

const match = (pattern: RegExp, value: unknown): value is string =>
  typeof value === 'string' && pattern.exec(value)?.[0] === value
const dangerous = new Set(['__proto__', 'prototype', 'constructor'])
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) rejectExtension('invalid-manifest')
  return value as Record<string, unknown>
}
function fields(value: unknown, required: readonly string[], optional: readonly string[] = []) {
  const item = record(value)
  if (required.some(key => !Object.hasOwn(item, key)) ||
      Object.keys(item).some(key => !required.includes(key) && !optional.includes(key))) rejectExtension('invalid-manifest')
  return item
}

// Parse only bounded JSON text; reject ambiguous keys and excessive nesting before
// returning data. JSON.parse alone silently accepts duplicate object keys.
export function parseExtensionJson(text: string, maxBytes: number, maxTokens: number = extensionLimits.jsonTokens): unknown {
  if (!Number.isSafeInteger(maxTokens) || maxTokens < 1 || maxTokens > 250_000) rejectExtension('limit')
  if (typeof text !== 'string' || text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes) rejectExtension('limit')
  let value: unknown
  try { value = JSON.parse(text) } catch { rejectExtension('invalid-json') }
  const stack: (Set<string> | null)[] = []
  let count = 0
  for (let pos = 0; pos < text.length; pos++) {
    const start = pos
    const char = text[pos]
    if (char === '"') {
      // JSON.parse has already checked escapes and termination. Scan linearly.
      pos++
      while (pos < text.length && text[pos] !== '"') {
        pos += text[pos] === '\\' ? 2 : 1
      }
    } else if (!'{}[]:,'.includes(char)) continue
    if (++count > maxTokens) rejectExtension('limit')
    const raw = text.slice(start, pos + 1)
    if (raw === '{' || raw === '[') {
      stack.push(raw === '{' ? new Set<string>() : null)
      if (stack.length > extensionLimits.jsonDepth) rejectExtension('limit')
    } else if (raw === '}' || raw === ']') {
      stack.pop()
    } else if (raw.startsWith('"')) {
      let i = pos + 1
      while (i < text.length && /\s/.test(text[i])) i++
      if (text[i] !== ':') continue
      const key: string = JSON.parse(raw)
      const keys = stack.at(-1)
      if (!keys || keys.has(key) || dangerous.has(key)) rejectExtension('invalid-json')
      keys.add(key)
    }
  }
  // JSON permits numeric literals outside the finite IEEE-754 range.
  const pending = [value]
  while (pending.length) {
    const item = pending.pop()
    if (typeof item === 'number' && !Number.isFinite(item)) rejectExtension('invalid-json')
    if (item && typeof item === 'object') {
      for (const child of Object.values(item)) pending.push(child)
    }
  }
  return value
}

function version(value: unknown): string {
  if (typeof value !== 'string') rejectExtension('invalid-manifest')
  try { updateChannel(value) } catch { rejectExtension('invalid-manifest') }
  return value
}
function range(value: unknown): [string, string] {
  if (typeof value !== 'string' || value.length > 128) rejectExtension('invalid-manifest')
  const m = /^>=(\d+\.\d+\.\d+) <(\d+\.\d+\.\d+)$/.exec(value)
  if (!m || m[0] !== value) rejectExtension('invalid-manifest')
  const min = version(m[1]), max = version(m[2])
  if (compareUpdateVersions(min, max) >= 0) rejectExtension('invalid-manifest')
  return [min, max]
}
export function extensionCompatible(manifest: ExtensionManifest, current: string): boolean {
  try {
    const [min, max] = range(manifest.engine)
    return updateChannel(current) === 'stable' &&
      compareUpdateVersions(current, min) >= 0 && compareUpdateVersions(current, max) < 0
  } catch { return false }
}
function localized(value: unknown, max: number): LocalizedText {
  const item = fields(value, ['en'], ['pt', 'es', 'zh-Hans'])
  for (const text of Object.values(item)) {
    if (typeof text !== 'string' || text.length > max || !text.trim() || text.trim() !== text ||
        /\p{Cf}/u.test(text) || [...text].some(c => {
          const n = c.codePointAt(0)!
          return n < 32 || (n >= 127 && n <= 159) || (n >= 0x202a && n <= 0x202e) ||
            (n >= 0x2066 && n <= 0x2069) || (n >= 0xd800 && n <= 0xdfff) || c === '<' || c === '>'
        })) rejectExtension('invalid-manifest')
  }
  return Object.freeze({ ...item }) as LocalizedText
}
export function isExtensionOrigin(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 256 || !value.startsWith('https://')) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.origin === value && !url.username && !url.password &&
      !url.hostname.includes('*') && !url.hostname.endsWith('.')
  } catch { return false }
}
export function extensionMatchesOrigin(manifest: ExtensionManifest, origin: string): boolean {
  return isExtensionOrigin(origin) && (manifest.scope.kind === 'universal' || manifest.scope.origins.includes(origin))
}

const segment = /^[a-z0-9][a-z0-9_-]{0,47}$/
const windowsDevice = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/
export function isExtensionResourcePath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length > 192 || path === 'manifest.json' || !path.endsWith('.json')) return false
  const parts = path.slice(0, -5).split('/')
  return parts.length <= 6 && parts.every(part =>
    match(segment, part) && !windowsDevice.test(part) && !dangerous.has(part))
}
function array(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value)) rejectExtension('invalid-manifest')
  if (value.length > max) rejectExtension('limit')
  return value
}
export function parseExtensionManifest(text: string): ExtensionManifest {
  const m = fields(parseExtensionJson(text, extensionLimits.manifestBytes),
    ['schemaVersion', 'id', 'version', 'engine', 'name', 'description', 'scope', 'permissions', 'files'])
  if (m.schemaVersion !== 1 || !match(/^[a-z][a-z0-9-]{0,31}\.[a-z][a-z0-9-]{0,31}$/, m.id) ||
      m.id.split('.').some(part => dangerous.has(part))) rejectExtension('invalid-manifest')
  const ver = version(m.version)
  range(m.engine)
  const engine = m.engine as string
  const scope = record(m.scope)
  let target: ExtensionManifest['scope']
  if (scope.kind === 'universal') {
    fields(scope, ['kind'])
    target = Object.freeze({ kind: 'universal' })
  } else if (scope.kind === 'game') {
    fields(scope, ['kind', 'origins'])
    const origins = array(scope.origins, extensionLimits.origins)
    if (!origins.length || !origins.every(isExtensionOrigin) || new Set(origins).size !== origins.length) rejectExtension('invalid-manifest')
    target = Object.freeze({ kind: 'game', origins: Object.freeze(origins.slice()) })
  } else rejectExtension('invalid-manifest')
  const permissions = array(m.permissions, extensionPermissions.length)
  if (!permissions.every((p): p is ExtensionPermission => extensionPermissions.includes(p as ExtensionPermission)) ||
      new Set(permissions).size !== permissions.length ||
      (target.kind === 'universal' && permissions.includes('game.state.read'))) rejectExtension('invalid-manifest')
  const files = array(m.files, extensionLimits.files).map(entry => {
    const file = fields(entry, ['path', 'size', 'sha256'])
    if (!isExtensionResourcePath(file.path)) rejectExtension('invalid-path')
    if (typeof file.size !== 'number' || !Number.isSafeInteger(file.size) || file.size <= 0 ||
        file.size > extensionLimits.resourceBytes || !match(/^[a-f0-9]{64}$/, file.sha256)) rejectExtension('invalid-manifest')
    return Object.freeze({ path: file.path, size: file.size, sha256: file.sha256 })
  })
  if (new Set(files.map(file => file.path)).size !== files.length) rejectExtension('invalid-inventory')
  if (files.reduce((sum, file) => sum + file.size, new TextEncoder().encode(text).length) > extensionLimits.packageBytes) rejectExtension('limit')
  return Object.freeze({
    schemaVersion: 1, id: m.id, version: ver, engine,
    name: localized(m.name, 100), description: localized(m.description, 1000),
    scope: target, permissions: Object.freeze(permissions.slice()), files: Object.freeze(files)
  })
}
