import { describe, expect, it } from 'vitest'
import { parseMarketplaceCatalog, catalogAcceptance, selectCompatibleRelease, marketplaceAsset, marketplaceLimits } from './catalog'

const now = 1_800_000_000
const hash = (n: number) => n.toString(16).padStart(64, '0')
const manifest = (id = 'example.panel', version = '1.0.0') => ({
  schemaVersion: 1, id, version, engine: '>=0.4.0 <1.0.0',
  name: { en: 'Example' }, description: { en: 'A panel' },
  scope: { kind: 'universal' }, permissions: ['panel.render'], files: []
})
const release = (id = 'example.panel', version = '1.0.0', n = 1) => ({
  manifest: manifest(id, version), sha256: hash(n), size: 200, sourceCommit: 'a'.repeat(40),
  releaseId: n, assetId: n
})
const entry = (id = 'example.panel', n = 1) => ({
  publisher: { namespace: id.split('.')[0], githubId: 123, githubLogin: 'example' },
  category: 'dashboards', releases: [release(id, '1.0.0', n)]
})
const doc = () => ({ schemaVersion: 1, revision: 1, issuedAt: now, expiresAt: now + 86400,
  entries: [entry()], revocations: [] as {id: string; version: string; sha256: string; reason: string}[] })
const parse = (v: unknown) => parseMarketplaceCatalog(new TextEncoder().encode(JSON.stringify(v)))
describe('marketplace catalog contract (not authentication)', () => {
  it('accepts empty and bounded immutable catalogs, derives fixed asset path', () => {
    expect(parse({...doc(), entries: []}).entries).toEqual([])
    const c = parse(doc())
    expect(Object.isFrozen(c.entries[0].releases[0].manifest)).toBe(true)
    expect(Object.isFrozen(c.entries)).toBe(true)
    expect(marketplaceAsset(c.entries[0].releases[0])).toBe('https://github.com/melloxyz/IdleProject-Marketplace/releases/download/ext-example.panel-v1.0.0/example.panel-1.0.0.idleext')
  })
  it.each([
    { schemaVersion: 2 }, { revision: 0 }, { revision: 1.5 },
    { expiresAt: now }, { expiresAt: now + 7 * 86400 + 1 },
    { unknown: true }
  ])('rejects invalid root %j', patch => expect(() => parse({...doc(), ...patch})).toThrow())
  it('rejects invalid bytes, duplicate and dangerous keys, and oversized documents', () => {
    expect(() => parseMarketplaceCatalog(new Uint8Array([255]))).toThrow()
    expect(() => parseMarketplaceCatalog(new Uint8Array(marketplaceLimits.catalogBytes + 1))).toThrow()
    for (const text of ['{"revision":1,"revision":2}', '{"__proto__":{}}', '{"revision":1,"rev\\u0069sion":2}']) {
      expect(() => parseMarketplaceCatalog(new TextEncoder().encode(text))).toThrow()
    }
  })
  it('rejects duplicate identities, versions, digests and asset IDs', () => {
    const a = entry()
    expect(() => parse({...doc(), entries: [a, a]})).toThrow()
    expect(() => parse({...doc(), entries: [{...a, releases: [release(), release('example.panel', '1.0.0', 2)]}]})).toThrow()
    expect(() => parse({...doc(), entries: [{...a, releases: [release(), {...release('example.panel', '2.0.0', 2), sha256: hash(1)}]}]})).toThrow()
    expect(() => parse({...doc(), entries: [{...a, releases: [release(), {...release('example.panel', '2.0.0', 2), assetId: 1}]}]})).toThrow()
  })
  it('rejects namespace spoofing, arbitrary URL and unsupported manifest permissions', () => {
    const a = entry()
    expect(() => parse({...doc(), entries: [entry('idleproject.panel')]})).toThrow()
    expect(() => parse({...doc(), entries: [{...a, publisher: {...a.publisher, namespace: 'other'}}]})).toThrow()
    for (const patch of [{url:'https://evil.test/file'}, {size:1_500_001}, {sha256:'f'}, {sourceCommit:'main'},
      {manifest:{...manifest(),permissions:['game.state.write']}}]) {
      expect(() => parse({...doc(), entries:[{...a,releases:[{...release(),...patch}]}]})).toThrow()
    }
  })
  it('rejects 501 entries', () => expect(() => parse({...doc(),entries:Array.from({length:501},()=>entry())})).toThrow())
  it('accepts 500 small unique entries within byte limits', () => {
    const entries = Array.from({length:500}, (_,i) => entry('example.panel' + i, i+1))
    expect(parse({...doc(), entries}).entries).toHaveLength(500)
  })
  it('selects highest compatible stable version without downgrading or selecting revoked packages', () => {
    const a = entry()
    const c = parse({...doc(), entries:[{...a, releases:[release(),release('example.panel','2.0.0',2),
      release('example.panel','3.0.0-beta',3), {...release('example.panel','4.0.0',4),manifest:{...manifest('example.panel','4.0.0'),engine:'>=1.0.0 <2.0.0'}}]}],
      revocations:[{id:'example.panel',version:'2.0.0',sha256:hash(2),reason:'security'}]})
    expect(selectCompatibleRelease(c,'example.panel','0.4.18')?.manifest.version).toBe('1.0.0')
    expect(selectCompatibleRelease(c,'example.panel','0.4.18','1.0.0')).toBeNull()
    expect(selectCompatibleRelease(c,'example.panel','0.4.18',undefined,[hash(1)])).toBeNull()
  })
  it('rejects expired, future, rollback and equivocation; same exact bytes remain valid', () => {
    const c = parse(doc()), previous = {revision:1,sha256:hash(1)}
    expect(catalogAcceptance(c,hash(1),now,previous)).toBe('fresh')
    expect(catalogAcceptance(c,hash(2),now,previous)).toBe('equivocation')
    expect(catalogAcceptance(c,hash(1),now,{revision:2,sha256:hash(2)})).toBe('rollback')
    expect(catalogAcceptance(c,hash(1),now+86400)).toBe('expired')
    expect(catalogAcceptance(c,hash(1),now-301)).toBe('future')
  })
})

describe('provider and revocation restrictions', () => {
  const official = (id: string) => ({...entry(id), publisher:{namespace:'idleproject',githubId:93786073,githubLogin:'melloxyz'}})
  const dashboard = {...manifest('idleproject.pokeidle','0.3.0'),scope:{kind:'game',origins:['https://pokeidle.io']},
    permissions:['panel.render','game.state.read'],files:[{path:'dashboard.json',size:100,sha256:hash(123)}]}
  it('accepts the existing reviewed dashboard manifest only for its exact host provider identity', () => {
    const a = official('idleproject.pokeidle')
    expect(parse({...doc(),entries:[{...a,releases:[{...release(),manifest:dashboard}]}]}).entries).toHaveLength(1)
    for (const m of [{...dashboard,id:'idleproject.fake'}, {...dashboard,scope:{kind:'game',origins:['https://evil.test']}},
      {...dashboard,permissions:['panel.render','storage.local']}, {...dashboard,files:[]}]) {
      expect(() => parse({...doc(),entries:[{...a,releases:[{...release(),manifest:m}]}]})).toThrow()
    }
    const b = entry()
    expect(() => parse({...doc(),entries:[{...b,releases:[{...release(),manifest:{...manifest(),files:dashboard.files}}]}]})).toThrow()
  })
  it('rejects conflicting revoked identities and invalid reason codes', () => {
    const revoked = {id:'example.old',version:'1.0.0',sha256:hash(10),reason:'security'}
    expect(parse({...doc(), revocations:[revoked]}).revocations).toHaveLength(1)
    expect(() => parse({...doc(),revocations:[revoked,{...revoked,sha256:hash(11)}]})).toThrow()
    expect(() => parse({...doc(),revocations:[{...revoked,reason:'untrusted'}]})).toThrow()
    expect(() => parse({...doc(),revocations:[{...revoked,sha256:hash(1)}]})).toThrow()
  })
})
