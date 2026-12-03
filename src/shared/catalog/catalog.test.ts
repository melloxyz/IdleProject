import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseCatalog, CATALOG_LIMITS, CatalogError } from './validation'
import { catalogUrl } from './urls'
import { searchCatalog, localizedText } from './search'
import { matchCatalogTabs } from './matching'

const entry = (patch: Record<string, unknown> = {}) => ({
  id: 'fixture-one', name: 'Fixture One', description: { en: 'Incremental game', pt: 'Aventura \u00e9pica' },
  canonicalUrl: 'https://example.com/play', categories: ['idle'], tags: ['fantasy'],
  enabled: true, reviewedAt: '2026-12-03', sources: ['https://example.com/about'], ...patch
})
const document = (...entries: unknown[]) => ({ schemaVersion: 1, revision: 1, entries })
const parse = (...entries: unknown[]) => parseCatalog(JSON.stringify(document(...entries)))
const reject = (...entries: unknown[]) => expect(() => parse(...entries)).toThrow(CatalogError)

describe('catalog document', () => {
  it('validates the tracked catalog from disk without pinning its revision or inventory', () => {
    expect(parseCatalog(readFileSync('catalog/games.json', 'utf8'))).toMatchObject({ schemaVersion: 1 })
    expect(parseCatalog(JSON.stringify({ schemaVersion: 1, revision: 0, entries: [] }))).toEqual({ schemaVersion: 1, revision: 0, entries: [] })
  })
  it('normalizes URLs without changing meaningful path, query or fragment', () => {
    expect(parse(entry({ canonicalUrl: 'https://EXAMPLE.com:443/play?a=1#start' })).entries[0].canonicalUrl)
      .toBe('https://example.com/play?a=1#start')
  })
  it.each(['', '{', 'null', '[]', '{"schemaVersion":2,"revision":0,"entries":[]}',
    '{"schemaVersion":1,"revision":-1,"entries":[]}', '{"schemaVersion":1,"revision":9007199254740992,"entries":[]}',
    '{"schemaVersion":1,"revision":1,"entries":[],"extra":true}',
    '{"schemaVersion":1,"revision":1,"entries":{}}'])('rejects malformed root %s', raw => {
    expect(() => parseCatalog(raw)).toThrow(CatalogError)
  })
  it('enforces the UTF-8 byte and entry count limits', () => {
    expect(() => parseCatalog(' '.repeat(CATALOG_LIMITS.bytes + 1))).toThrow(CatalogError)
    expect(() => parseCatalog('\u00e9'.repeat(CATALOG_LIMITS.bytes / 2 + 1))).toThrow(CatalogError)
    expect(() => parse(...Array.from({ length: CATALOG_LIMITS.entries + 1 }, (_, i) => entry({ id: 'fixture-' + i, canonicalUrl: 'https://example.com/' + i })))).toThrow(CatalogError)
  })
  it.each(['__proto__', 'constructor', 'prototype', 'UPPER', '-start', 'a'.repeat(65)])('rejects unsafe id %s', id => reject(entry({ id })))
  it('rejects duplicate IDs and duplicate normalized full URLs even for disabled entries', () => {
    reject(entry(), entry({ canonicalUrl: 'https://example.com/other' }))
    reject(entry(), entry({ id: 'fixture-two', enabled: false, canonicalUrl: 'https://EXAMPLE.COM:443/play' }))
    expect(parse(entry(), entry({ id: 'fixture-two', canonicalUrl: 'https://example.com/other' })).entries).toHaveLength(2)
  })
  it.each([
    { name: '' }, { name: '<img src=x>' }, { name: 'a'.repeat(101) }, { name: 'a\u202eb' },
    { description: { pt: 'Missing fallback' } }, { description: { en: 'valid', fr: 'invalid' } },
    { description: { en: 'a'.repeat(1001) } }, { description: { en: 'bad\u0000text' } },
    { categories: [] }, { categories: ['Idle'] }, { categories: ['idle', 'idle'] },
    { tags: ['<script>'] }, { tags: Array(13).fill('tag') }, { enabled: 'true' },
    { featuredOrder: -1 }, { featuredOrder: 1.5 }, { reviewedAt: '2026-02-30' },
    { sources: [] }, { sources: ['http://example.com'] }, { extra: true }
  ])('rejects invalid metadata %#', patch => reject(entry(patch)))
  it('validates leap dates and all four locales', () => {
    expect(parse(entry({ reviewedAt: '2024-02-29', description: { en: 'Game', pt: 'Jogo', es: 'Juego', 'zh-Hans': '\u6e38\u620f' } })).entries).toHaveLength(1)
  })
  it('rejects unsafe image references and accepts only bounded raster metadata', () => {
    const sha256 = 'a'.repeat(64)
    for (const path of ['../x.png', 'catalog/assets/x.svg', 'catalog/assets/../x.png', 'https://example.com/x.png', 'catalog/assets/x.png?q=1', 'catalog/assets/%2e%2e/x.png', 'catalog/assets/x.html']) {
      reject(entry({ image: { kind: 'asset', path, sha256 } }))
    }
    reject(entry({ image: { kind: 'asset', path: 'catalog/assets/x.png', sha256: 'bad' } }))
    reject(entry({ image: { kind: 'local', key: 'unregistered' } }))
    expect(parse(entry({ image: { kind: 'asset', path: 'catalog/assets/fixture.png', sha256 } })).entries[0].image)
      .toEqual({ kind: 'asset', path: 'catalog/assets/fixture.png', sha256 })
    expect(parse(entry({ image: { kind: 'local', key: 'placeholder' } })).entries[0].image).toEqual({ kind: 'local', key: 'placeholder' })
  })
  it('allows a disclosed same-origin referral without replacing canonical URL', () => {
    const referral = { url: 'https://example.com/play?ref=fixture', disclosure: { en: 'Maintainer may benefit.' } }
    expect(parse(entry({ referral })).entries[0]).toMatchObject({ canonicalUrl: 'https://example.com/play', referral })
    for (const url of ['https://other.example.com/play', 'https://example.com:444/play', 'http://example.com/play', 'https://example.com/play']) {
      reject(entry({ referral: { ...referral, url } }))
    }
    reject(entry({ referral: { ...referral, disclosure: { pt: 'Sem fallback' } } }))
  })
})

describe('catalog URL policy', () => {
  it.each(['http://example.com', 'example.com', 'https:/example.com', 'https://user:pass@example.com',
    'https://@example.com', 'https://example.com:444', 'https://localhost', 'https://foo.local',
    'https://127.0.0.1', 'https://0x7f000001', 'https://[::1]', 'https://example.com./',
    'https://example.com\\evil', 'https://example.com/\nfoo', 'https://example.com/%0a',
    ' https://example.com', 'https://example.com/a b', 'https://example.com/' + 'x'.repeat(2048)])('rejects %s', url => expect(catalogUrl(url)).toBeNull())
  it('accepts exact normalized HTTPS identity', () => expect(catalogUrl('https://EXAMPLE.com:443')).toBe('https://example.com/'))
})

describe('catalog discovery', () => {
  const catalog = () => parse(
    entry({ featuredOrder: 1 }),
    entry({ id: 'fixture-two', name: 'Fixture Two', canonicalUrl: 'https://example.com/2', featuredOrder: 1, categories: ['rpg'], description: { en: 'Quest', 'zh-Hans': '\u6e38\u620f' } }),
    entry({ id: 'fixture-hidden', canonicalUrl: 'https://example.com/hidden', enabled: false, featuredOrder: 0 })
  )
  it('searches localized description, fallback, name and tags with case/accent normalization', () => {
    expect(searchCatalog(catalog(), 'pt', 'EPICA').map(e => e.id)).toEqual(['fixture-one'])
    expect(searchCatalog(catalog(), 'pt', 'quest').map(e => e.id)).toEqual(['fixture-two'])
    expect(searchCatalog(catalog(), 'zh-Hans', '\u6e38\u620f').map(e => e.id)).toEqual(['fixture-two'])
    expect(searchCatalog(catalog(), 'en', 'fixture fantasy').map(e => e.id)).toEqual(['fixture-one', 'fixture-two'])
  })
  it('excludes disabled entries, filters by category and sorts deterministically without mutation', () => {
    const c = catalog()
    c.entries.reverse()
    expect(searchCatalog(c, 'en').map(e => e.id)).toEqual(['fixture-one', 'fixture-two'])
    expect(searchCatalog(c, 'en', '', 'rpg').map(e => e.id)).toEqual(['fixture-two'])
    expect(c.entries[0].id).toBe('fixture-hidden')
    expect(localizedText({ en: 'fallback' }, 'pt')).toBe('fallback')
  })
  it('returns every exact visible or archived match, never domain-only or HTTP', () => {
    const tabs = [
      { id: 'a', baseUrl: 'https://EXAMPLE.com:443/play', archived: false },
      { id: 'b', baseUrl: 'https://example.com/play', archived: true },
      { id: 'c', baseUrl: 'https://example.com/other', archived: false },
      { id: 'd', baseUrl: 'http://example.com/play', archived: false },
      { id: 'e', baseUrl: 'https://example.com/play?x=1', archived: false }
    ]
    expect(matchCatalogTabs(catalog().entries[0], tabs)).toEqual({ visible: ['a'], archived: ['b'] })
    expect(tabs).toHaveLength(5)
  })
})

describe('catalog hardening regression', () => {
  it('accepts valid UTF-8 bytes and rejects invalid byte sequences', () => {
    const raw = JSON.stringify(document(entry()))
    expect(parseCatalog(new TextEncoder().encode(raw))).toEqual(parseCatalog(raw))
    expect(() => parseCatalog(Uint8Array.of(0xc0, 0xaf))).toThrow(CatalogError)
    expect(() => parseCatalog(new Uint8Array(CATALOG_LIMITS.bytes + 1))).toThrow(CatalogError)
  })
  it('reports stable error codes without echoing untrusted data', () => {
    try {
      parse(entry({ canonicalUrl: 'https://secret:password@example.com' }))
      expect.fail('invalid URL accepted')
    } catch (error) {
      expect(error).toMatchObject({ code: 'field', field: 'entries[0].canonicalUrl' })
      expect(String(error)).not.toContain('secret')
    }
  })
  it('rejects prototype keys and nonportable asset names', () => {
    expect(() => parseCatalog('{"schemaVersion":1,"revision":0,"entries":[],"__proto__":{}}')).toThrow(CatalogError)
    reject(entry({ image: { kind: 'asset', path: 'catalog/assets/con.png', sha256: 'a'.repeat(64) } }))
    reject(entry({ image: { kind: 'local', key: 'placeholder', path: 'catalog/assets/x.png' } }))
    reject(entry({ referral: { url: 'https://example.com/ref', disclosure: { en: 'Benefit' }, autoOpen: true } }))
  })
  it('accepts exactly the configured maximum entries and deterministically orders ties', () => {
    const entries = Array.from({ length: CATALOG_LIMITS.entries }, (_, i) =>
      entry({ id: 'fixture-' + String(i).padStart(3, '0'), canonicalUrl: 'https://example.com/' + i }))
    const parsed = parse(...entries.reverse())
    expect(searchCatalog(parsed, 'en').map(e => e.id)).toEqual(entries.map(e => String(e.id)).sort())
    expect(searchCatalog(parsed, 'en', 'x'.repeat(257))).toEqual([])
  })
  it('rejects ambiguous authority spellings and preserves full distinct URLs', () => {
    for (const url of ['https://example.com/\u0085x', 'https://example.com/\u202ex', 'https://example.com/%C2%85x', 'https://example.com/%E2%80%AEx', 'https://example.com/%ZZ', 'https://%65xample.com', 'https://example.com:0443', 'https://foo.internal', 'https://example.com:443@other.com']) {
      expect(catalogUrl(url)).toBeNull()
    }
    const c = parse(entry(), entry({ id: 'fixture-two', canonicalUrl: 'https://example.com/play#other' }))
    expect(c.entries).toHaveLength(2)
  })
})
