import { describe, expect, it } from 'vitest'
import { parseCatalog } from './validation'
import { catalogSections, hubText } from './hubView'
import { LOCALES } from '../types'
import { discoverCoverCandidates, isPublicIPv4 } from '../../../scripts/catalog-cover.mjs'

const entry = (id: string, extra = {}) => ({
  id, name: id, description: { en: 'Example game' }, canonicalUrl: 'https://example.com/' + id,
  categories: ['idle'], tags: [], enabled: true, reviewedAt: '2026-12-03',
  sources: ['https://example.com'], ...extra
})
const partner = (order: number, paid = true) => ({ order, paid, disclosure: { en: 'Partner placement' } })
const raw = (version: number, entries: unknown[]) => JSON.stringify({ schemaVersion: version, revision: 2, entries })
describe('partner placement', () => {
  it('continues accepting schema 1, and requires schema 2 for explicit partnerships', () => {
    expect(parseCatalog(raw(1, [entry('alpha')])).schemaVersion).toBe(1)
    expect(() => parseCatalog(raw(1, [entry('alpha', {partner: partner(1)})]))).toThrow()
    expect(parseCatalog(raw(2, [entry('alpha', {partner: partner(1)})])).entries[0].partner).toEqual(partner(1))
  })
  it.each([{order:-1,paid:true,disclosure:{en:'x'}},{order:1,paid:'yes',disclosure:{en:'x'}},{order:1,paid:false,disclosure:{pt:'x'}},{...partner(1),extra:true}])('rejects invalid partner metadata %#', value => {
    expect(() => parseCatalog(raw(2,[entry('alpha',{partner:value})]))).toThrow()
  })
  it('keeps commercial placement separate, deterministic and bounded; search still finds partners', () => {
    const catalog = parseCatalog(raw(2, [
      entry('alpha',{partner:partner(2),featuredOrder:0}), entry('beta',{partner:partner(1)}),
      entry('gamma',{partner:partner(1,false)}), entry('delta',{partner:partner(3)}),
      entry('disabled',{partner:partner(0),enabled:false}), entry('editorial',{featuredOrder:1})
    ]))
    const sections = catalogSections(catalog,'en','','')
    expect(sections.partners.map(e=>e.id)).toEqual(['beta','gamma','alpha'])
    expect(sections.featured.map(e=>e.id)).toEqual(['editorial'])
    expect(sections.all).toHaveLength(5)
    expect(catalogSections(catalog,'en','delta','').partners.map(e=>e.id)).toEqual(['delta'])
  })
  it('localizes commercial disclosure in every locale', () => {
    for(const locale of LOCALES) for(const key of ['partners','partner','sponsored','partnerInfo'] as const) expect(hubText(locale,key)).toBeTruthy()
  })
})
describe('maintainer cover discovery', () => {
  it('suggests only static metadata in priority order, resolving relative URLs', () => {
    const html = '<html><head><!-- <meta property="og:image" content="https://bad.example.com/fake.jpg"> --><script>const s="<meta property=\'og:image\' content=\'https://bad.example.com/script.jpg\'>"</script><meta content="/cover.jpg?x=1&amp;y=2" property="og:image"><meta name="twitter:image" content="https://cdn.example.com/twitter.png"><meta property="og:image" content="/cover.jpg?x=1&amp;y=2"></head></html>'
    expect(discoverCoverCandidates(html,'https://example.com/game')).toEqual([
      {source:'og:image',url:'https://example.com/cover.jpg?x=1&y=2'},
      {source:'twitter:image',url:'https://cdn.example.com/twitter.png'}
    ])
  })
  it('rejects non-HTTPS, credentials, local names, literal IP and executable image candidates', () => {
    const html = ['http://example.com/a.png','https://u:p@example.com/a.png','https://localhost/a.png','https://127.0.0.1/a.png','javascript:alert(1)','https://example.com/a.svg'].map(x=>'<meta property="og:image" content="'+x+'">').join('')
    expect(discoverCoverCandidates(html,'https://example.com')).toEqual([])
  })
  it.each(['127.0.0.1','0.1.2.3','10.0.0.1','100.64.0.1','169.254.169.254','172.16.0.1','192.168.1.1','192.0.2.1','198.18.0.1','198.51.100.1','203.0.113.1','224.0.0.1','::1'])('rejects non-public IPv4 target %s', address => {
    expect(isPublicIPv4(address)).toBe(false)
  })
  it('allows a public IPv4 target', () => expect(isPublicIPv4('93.184.216.34')).toBe(true))
})
