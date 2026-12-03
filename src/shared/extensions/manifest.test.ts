import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { parseExtensionManifest, extensionMatchesOrigin, extensionCompatible } from './manifest'
import { validateExtensionPackage } from '../../main/extensions/packageValidation'

const bytes = (value: string) => new TextEncoder().encode(value)
const data = bytes('{"title":"Example"}')
const sha256 = createHash('sha256').update(data).digest('hex')
const fixture = () => ({
  schemaVersion: 1, id: 'example.reader', version: '1.2.3',
  engine: '>=0.4.0 <0.6.0', name: { en: 'Example reader', pt: 'Leitor' },
  description: { en: 'Synthetic example' },
  scope: { kind: 'game', origins: ['https://example.test'] },
  permissions: ['game.state.read', 'panel.render'],
  files: [{ path: 'panels/summary.json', size: data.length, sha256 }]
})
const parse = (value: unknown) => parseExtensionManifest(JSON.stringify(value))
const bundle = (manifest = fixture(), content = data) => [
  { path: 'manifest.json', bytes: bytes(JSON.stringify(manifest)) },
  { path: 'panels/summary.json', bytes: content }
]

describe('EE1 manifest contract', () => {
  it('accepts a bounded data-only manifest and exact origins', () => {
    const m = parse(fixture())
    expect(m.id).toBe('example.reader')
    expect(extensionMatchesOrigin(m, 'https://example.test')).toBe(true)
    expect(extensionMatchesOrigin(m, 'https://example.test.evil.test')).toBe(false)
    expect(extensionMatchesOrigin(m, 'https://example.test:444')).toBe(false)
    expect(extensionCompatible(m, '0.4.0')).toBe(true)
    expect(extensionCompatible(m, '0.6.0')).toBe(false)
    expect(extensionCompatible(m, '0.5.0-beta.1')).toBe(false)
  })
  it('rejects invisible format characters in approval metadata', () => {
    for (const value of ['safe\u200bname', 'safe\u200fname', 'safe\u061cname', 'safe\ufeffname']) {
      expect(() => parse({...fixture(),name:{en:value}})).toThrow()
    }
  })
  it('allows universal extensions without game access', () => {
    const m = parse({ ...fixture(), scope: { kind: 'universal' }, permissions: ['panel.render'] })
    expect(extensionMatchesOrigin(m, 'https://other.test')).toBe(true)
    expect(() => parse({ ...fixture(), scope: { kind: 'universal' } })).toThrow()
  })
  it.each(['Example.reader', 'example', 'example/reader', 'example.__proto__', 'example.reader\n'])('rejects invalid identity %s', id => {
    expect(() => parse({ ...fixture(), id })).toThrow()
  })
  it.each(['01.2.3', 'v1.2.3', '1.2.3-01', '1.2.3\n'])('rejects invalid version %s', version => {
    expect(() => parse({ ...fixture(), version })).toThrow()
  })
  it.each(['*', '^0.4.0', '>=0.6.0 <0.4.0', '>=0.4.0 <0.4.0'])('rejects unsupported or empty range %s', engine => {
    expect(() => parse({ ...fixture(), engine })).toThrow()
  })
  it.each(['https://*.example.test', 'http://example.test', 'https://user@example.test', 'https://example.test/path', 'https://example.test/', 'https://EXAMPLE.test', 'https://example.test:443', 'file:///tmp'])('rejects unsafe or noncanonical origin %s', origin => {
    expect(() => parse({ ...fixture(), scope: { kind: 'game', origins: [origin] } })).toThrow()
  })
  it('rejects unknown fields, permissions, duplicate entries and executable modes', () => {
    for (const value of [
      { ...fixture(), entry: 'index.js' },
      { ...fixture(), schemaVersion: 2 },
      { ...fixture(), permissions: ['network.fetch'] },
      { ...fixture(), permissions: ['panel.render', 'panel.render'] },
      { ...fixture(), files: [fixture().files[0], fixture().files[0]] },
      { ...fixture(), name: { en: 'x', fr: 'x' } },
      { ...fixture(), name: { pt: 'x' } },
      { ...fixture(), scope: { kind: 'game', origins: [] } }
    ]) expect(() => parse(value)).toThrow()
  })
  it.each(['../bad.json', 'a/../bad.json', 'C:/bad.json', 'a\\bad.json', 'a/%2e%2e.json', '/bad.json', 'a/con.json', 'a/aux/x.json', 'a.js', 'a/Bad.json', 'manifest.json', 'a//b.json'])('rejects unsafe resource path %s', path => {
    expect(() => parse({ ...fixture(), files: [{ ...fixture().files[0], path }] })).toThrow()
  })
  it('rejects duplicate JSON keys, malformed JSON and oversize input', () => {
    expect(() => parseExtensionManifest(JSON.stringify(fixture()).replace('"schemaVersion":1', '"schemaVersion":2,"schemaVersion":1'))).toThrow()
    expect(() => parseExtensionManifest('{')).toThrow()
    expect(() => parseExtensionManifest(' '.repeat(65537))).toThrow()
  })
})

describe('EE1 package integrity', () => {
  it('validates exact inventory, bytes and digest without filesystem access', () => {
    expect(validateExtensionPackage(bundle(), '0.4.0').id).toBe('example.reader')
  })
  it('rejects altered, missing, extra, duplicate and incompatible content', () => {
    const b = bundle()
    for (const value of [bundle(fixture(), bytes('{"title":"Altered"}')), b.slice(0, 1), [...b, { path: 'extra.json', bytes: data }], [...b, b[1]], [b[0], { ...b[1], path: '../summary.json' }]]) {
      expect(() => validateExtensionPackage(value, '0.4.0')).toThrow()
    }
    expect(() => validateExtensionPackage(b, '0.6.0')).toThrow()
  })
  it('rejects hashed non-JSON or malformed UTF-8 and dangerous object keys', () => {
    for (const content of [bytes('alert(1)'), new Uint8Array([255]), bytes('{"__proto__":{}}'), bytes('{"a":1,"a":2}')]) {
      const m = fixture()
      m.files[0] = { path: m.files[0].path, size: content.length, sha256: createHash('sha256').update(content).digest('hex') }
      expect(() => validateExtensionPackage(bundle(m, content), '0.4.0')).toThrow()
    }
  })
})

describe('EE1 adversarial boundaries', () => {
  it('enforces byte, nesting, file and total package quotas', () => {
    expect(() => parse({ ...fixture(), name: { en: '😀'.repeat(33000) } })).toThrow()
    expect(() => parse({ ...fixture(), scope: { kind: 'game', origins: Array.from({ length: 17 }, (_, i) => 'https://g' + i + '.test') } })).toThrow()
    const files = Array.from({ length: 5 }, (_, i) => ({ path: 'f' + i + '.json', size: 256 * 1024, sha256 }))
    expect(() => parse({ ...fixture(), files })).toThrow()
    expect(() => parseExtensionManifest('['.repeat(33) + '0' + ']'.repeat(33))).toThrow()
  })
  it('rejects escaped duplicate keys and invalid display strings', () => {
    expect(() => parseExtensionManifest('{"x":1,"\\u0078":2}')).toThrow()
    expect(() => parse({ ...fixture(), name: { en: '<script>' } })).toThrow()
    expect(() => parse({ ...fixture(), name: { en: 'a\u202eb' } })).toThrow()
  })
  it('returns immutable validated metadata and supports the four locales', () => {
    const m = parse({ ...fixture(), name: { en: 'Example', pt: 'Exemplo', es: 'Ejemplo', 'zh-Hans': '示例' }, version: '1.2.3-beta.1' })
    expect(Object.isFrozen(m)).toBe(true)
    expect(Object.isFrozen(m.files[0])).toBe(true)
    expect(Object.isFrozen(m.permissions)).toBe(true)
    expect(Object.isFrozen(m.name)).toBe(true)
    expect(m.name['zh-Hans']).toBe('示例')
  })
  it('validates bounded long strings without treating JSON data as executable', () => {
    const content = bytes(JSON.stringify({ text: 'x'.repeat(200_000) }))
    const m = fixture()
    m.files[0] = { path: m.files[0].path, size: content.length, sha256: createHash('sha256').update(content).digest('hex') }
    expect(validateExtensionPackage(bundle(m, content), '0.4.0').id).toBe(m.id)
  })
  it('rejects nonfinite numbers and deep resources despite valid hashes', () => {
    for (const content of [bytes('{"value":1e999}'), bytes('['.repeat(33) + '0' + ']'.repeat(33))]) {
      const m = fixture()
      m.files[0] = { path: m.files[0].path, size: content.length, sha256: createHash('sha256').update(content).digest('hex') }
      expect(() => validateExtensionPackage(bundle(m, content), '0.4.0')).toThrow()
    }
  })
})
