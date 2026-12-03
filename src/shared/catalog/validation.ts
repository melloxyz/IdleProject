import { isSafeId } from '../security'
import { isCatalogAssetPath } from './assetPolicy'
import { LOCALES } from '../types'
import { catalogUrl } from './urls'
import { CATALOG_SCHEMA_VERSION, type CatalogEntry, type CatalogImage, type CatalogReferral, type CatalogPartner, type GameCatalog, type LocalizedText } from './types'

export const CATALOG_LIMITS = Object.freeze({
  bytes: 1024 * 1024, entries: 256, id: 64, name: 100, description: 1000,
  categories: 12, tags: 12, label: 48, sources: 8, featuredOrder: 65535, assetPath: 160
})
export type CatalogErrorCode = 'size' | 'json' | 'schema' | 'revision' | 'field' | 'duplicate'
export class CatalogError extends Error {
  constructor(readonly code: CatalogErrorCode, readonly field: string) {
    super('Invalid catalog: ' + code + ' at ' + field)
    this.name = 'CatalogError'
  }
}
function fail(code: CatalogErrorCode, field: string): never {
  throw new CatalogError(code, field)
}
type RecordValue = Record<string, unknown>
function record(value: unknown, required: readonly string[], optional: readonly string[], field: string): RecordValue {
  if (typeof value !== 'object' || value === null || Array.isArray(value) ||
      Object.getPrototypeOf(value) !== Object.prototype) fail('field', field)
  const obj = value as RecordValue
  if (!required.every(key => Object.hasOwn(obj, key)) ||
      !Object.keys(obj).every(key => required.includes(key) || optional.includes(key))) fail('field', field)
  return obj
}
function plainText(value: unknown, max: number, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || value.length > max ||
      /[<>]/u.test(value) || Array.from(value).some(ch => {
        const cp = ch.codePointAt(0)!
        return cp < 32 || (cp >= 127 && cp <= 159) || (cp >= 0xd800 && cp <= 0xdfff) ||
          cp === 0x061c || cp === 0x200e || cp === 0x200f || (cp >= 0x202a && cp <= 0x202e) ||
          (cp >= 0x2066 && cp <= 0x2069) || cp === 0x2028 || cp === 0x2029
      })) fail('field', field)
  return value
}
function slug(value: unknown, max: number, field: string): string {
  const s = plainText(value, max, field)
  if (!isSafeId(s) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)) fail('field', field)
  return s
}
function localized(value: unknown, max: number, field: string): LocalizedText {
  const obj = record(value, ['en'], LOCALES.filter(locale => locale !== 'en'), field)
  const result: LocalizedText = { en: plainText(obj.en, max, field + '.en') }
  for (const locale of LOCALES) {
    if (locale !== 'en' && Object.hasOwn(obj, locale)) result[locale] = plainText(obj[locale], max, field + '.' + locale)
  }
  return result
}
function integer(value: unknown, max: number, field: string, code: CatalogErrorCode = 'field'): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) fail(code, field)
  return value
}
function list<T>(value: unknown, min: number, max: number, field: string, decode: (item: unknown, field: string) => T): T[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) fail('field', field)
  const result = value.map((item, i) => decode(item, field + '[' + i + ']'))
  if (new Set(result).size !== result.length) fail('duplicate', field)
  return result
}
function web(value: unknown, field: string): string {
  return catalogUrl(value) ?? fail('field', field)
}
function date(value: unknown, field: string): string {
  const s = plainText(value, 10, field)
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(s)) fail('field', field)
  const parsed = new Date(s + 'T00:00:00.000Z')
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== s) fail('field', field)
  return s
}
function image(value: unknown, field: string): CatalogImage {
  const obj = record(value, ['kind'], ['key', 'path', 'sha256'], field)
  if (obj.kind === 'local') {
    record(value, ['kind', 'key'], [], field)
    if (obj.key !== 'placeholder') fail('field', field + '.key')
    return { kind: 'local', key: 'placeholder' }
  }
  record(value, ['kind', 'path', 'sha256'], [], field)
  if (obj.kind !== 'asset') fail('field', field + '.kind')
  const path = plainText(obj.path, CATALOG_LIMITS.assetPath, field + '.path')
  // Flat, lowercase reviewed repository paths, portable across filesystems.
  if (!isCatalogAssetPath(path)) fail('field', field + '.path')
  if (typeof obj.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(obj.sha256)) fail('field', field + '.sha256')
  return { kind: 'asset', path, sha256: obj.sha256 }
}
function referral(value: unknown, canonical: string, field: string): CatalogReferral {
  const obj = record(value, ['url', 'disclosure'], [], field)
  const url = web(obj.url, field + '.url')
  if (url === canonical || new URL(url).origin !== new URL(canonical).origin) fail('field', field + '.url')
  return { url, disclosure: localized(obj.disclosure, CATALOG_LIMITS.description, field + '.disclosure') }
}
function partner(value: unknown, field: string): CatalogPartner {
  const obj = record(value, ['order','paid','disclosure'], [], field)
  if (typeof obj.paid !== 'boolean') fail('field', field + '.paid')
  return { order: integer(obj.order, CATALOG_LIMITS.featuredOrder, field + '.order'), paid: obj.paid, disclosure: localized(obj.disclosure, CATALOG_LIMITS.description, field + '.disclosure') }
}
function decodeEntry(value: unknown, field: string, version: 1 | 2): CatalogEntry {
  const obj = record(value, ['id', 'name', 'description', 'canonicalUrl', 'categories', 'tags', 'enabled', 'reviewedAt', 'sources'],
    version === 2 ? ['featuredOrder', 'image', 'referral', 'partner'] : ['featuredOrder', 'image', 'referral'], field)
  if (typeof obj.enabled !== 'boolean') fail('field', field + '.enabled')
  const canonicalUrl = web(obj.canonicalUrl, field + '.canonicalUrl')
  const result: CatalogEntry = {
    id: slug(obj.id, CATALOG_LIMITS.id, field + '.id'),
    name: plainText(obj.name, CATALOG_LIMITS.name, field + '.name'),
    description: localized(obj.description, CATALOG_LIMITS.description, field + '.description'),
    canonicalUrl,
    categories: list(obj.categories, 1, CATALOG_LIMITS.categories, field + '.categories', (item, at) => slug(item, CATALOG_LIMITS.label, at)),
    tags: list(obj.tags, 0, CATALOG_LIMITS.tags, field + '.tags', (item, at) => plainText(item, CATALOG_LIMITS.label, at)),
    enabled: obj.enabled,
    reviewedAt: date(obj.reviewedAt, field + '.reviewedAt'),
    sources: list(obj.sources, 1, CATALOG_LIMITS.sources, field + '.sources', web)
  }
  if (Object.hasOwn(obj, 'featuredOrder')) result.featuredOrder = integer(obj.featuredOrder, CATALOG_LIMITS.featuredOrder, field + '.featuredOrder')
  if (Object.hasOwn(obj, 'image')) result.image = image(obj.image, field + '.image')
  if (Object.hasOwn(obj, 'referral')) result.referral = referral(obj.referral, canonicalUrl, field + '.referral')
  if (Object.hasOwn(obj, 'partner')) result.partner = partner(obj.partner, field + '.partner')
  return result
}

/** Parses a complete untrusted JSON document. Invalid entries reject the whole catalog. */
export function parseCatalog(input: string | Uint8Array): GameCatalog {
  if (input.length > CATALOG_LIMITS.bytes) fail('size', 'document')
  let raw: string
  if (typeof input === 'string') {
    if (new TextEncoder().encode(input).length > CATALOG_LIMITS.bytes) fail('size', 'document')
    raw = input
  } else {
    try { raw = new TextDecoder('utf-8', { fatal: true }).decode(input) }
    catch { return fail('json', 'document') }
  }
  let value: unknown
  try { value = JSON.parse(raw) } catch { return fail('json', 'document') }
  const root = record(value, ['schemaVersion', 'revision', 'entries'], [], 'document')
  if (root.schemaVersion !== 1 && root.schemaVersion !== CATALOG_SCHEMA_VERSION) fail('schema', 'schemaVersion')
  const revision = integer(root.revision, Number.MAX_SAFE_INTEGER, 'revision', 'revision')
  const version = root.schemaVersion
  const entries = list(root.entries, 0, CATALOG_LIMITS.entries, 'entries', (value, field) => decodeEntry(value, field, version))
  const ids = new Set<string>()
  const urls = new Set<string>()
  for (const entry of entries) {
    if (ids.has(entry.id)) fail('duplicate', 'entries.id')
    if (urls.has(entry.canonicalUrl)) fail('duplicate', 'entries.canonicalUrl')
    ids.add(entry.id)
    urls.add(entry.canonicalUrl)
  }
  return { schemaVersion: version, revision, entries }
}
