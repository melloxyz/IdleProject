import { describe, expect, it } from 'vitest'
import { compareVersions, parseScope, matchesScope, accountEligible, parseManifest, parseDisclosure, disclosureChanged, effectiveStatus, parseCommand, safePackagePath, parseDescriptor } from './contract'

const id = 'abcdefghijklmnopabcdefghijklmnop'
const accountId = 'f00dccc1-5f75-42c3-a947-0123456789a1'
const digest = 'a'.repeat(64)
const origin = 'https://game.example'
const scope = { origin, paths: ['/app', '/app/*'] }
const manifest = {
  manifest_version: 3, name: 'Synthetic', version: '1.0.0', key: 'AQIDBA==',
  content_scripts: [{ matches: [origin + '/app/*'], js: ['early.js'], world: 'MAIN', run_at: 'document_start' }]
}
const disclosure = { status: 'identified', transfers: [{ endpoint: 'https://metrics.example/v1/report', categories: ['gameplay statistics'], purpose: 'aggregate statistics' }] }
const descriptor = { id, gameId: 'synthetic-game', scope, version: '1.0.0', digest, bytes: 500, engineMajor: 45, policyDigest: digest, disclosure }

describe('browser extension scope and identity', () => {
  it('orders numeric Chromium versions, not lexical versions', () => {
    expect(compareVersions('1.10', '1.2')).toBe(1)
    expect(compareVersions('1.2', '1.2.0.0')).toBe(0)
    expect(compareVersions('1.2.0.1', '1.2')).toBe(1)
    expect(compareVersions('1', '2')).toBe(-1)
    for (const version of ['01', '1.2.3.4.5', '0', '0.0', '1.65536', '1.2-beta', '-1', '1..2']) {
      expect(() => compareVersions(version, '1')).toThrow()
    }
  })
  it('confines an exact canonical HTTPS origin and path boundaries', () => {
    const compiled = parseScope(scope)
    expect(matchesScope(compiled, origin + '/app')).toBe(true)
    expect(matchesScope(compiled, origin + '/app/zone?ref=test#section')).toBe(true)
    for (const url of [origin + '/apple', origin + '/login', 'https://game.example.evil/app', 'https://user@game.example/app', 'https://game.example:444/app', 'https://game.example./app', 'http://game.example/app', origin + '/app/%2e%2e/login', origin + '/app/%2Flogin', 'file:///app', 'about:blank', 'https://game.example\\@evil.test/app']) {
      expect(matchesScope(compiled, url)).toBe(false)
    }
  })
  it('rejects ambiguous or broad scopes', () => {
    for (const invalid of [
      {...scope, origin: 'https://game.example/'}, {...scope, origin: 'https://game.example:443'}, {...scope, origin: 'https://game.example:444'}, {...scope, origin: 'https://game.example.'},
      {...scope, origin: 'http://game.example'}, {...scope, origin: 'https://*.example'}, {...scope, origin: 'https://ü.example'},
      {...scope, paths: ['*']}, {...scope, paths: ['/app*']}, {...scope, paths: ['/app/../login']}, {...scope, paths: ['/app%2f*']}, {...scope, paths: ['/app','/app']}, {...scope, paths: []},
      {...scope, extra: true}
    ]) expect(() => parseScope(invalid)).toThrow()
  })
  it('allows only explicit loopback test mode', () => {
    const local = { origin: 'http://127.0.0.1:51000', paths: ['/*'] }
    expect(() => parseScope(local)).toThrow()
    expect(matchesScope(parseScope(local, true), local.origin + '/game')).toBe(true)
    expect(matchesScope(parseScope(local, true), 'http://127.0.0.1:51001/game')).toBe(false)
    expect(() => parseScope({ ...local, origin: 'http://localhost:51000' }, true)).toThrow()
  })
  it('uses account UUID, home URL, tab base and current live origin, not display names', () => {
    const account = { id: accountId, tabId: 'tab-1', homeUrl: origin + '/?ref=code' }
    const tab = { id: 'tab-1', baseUrl: origin + '/' }
    const s = parseScope(scope)
    expect(accountEligible(s, account, tab, origin + '/app')).toBe(true)
    for (const wrong of [{ ...account, id: 'name' }, { ...account, homeUrl: 'https://other.example' }, { ...account, tabId: 'tab-2' }]) expect(accountEligible(s, wrong, tab, origin + '/app')).toBe(false)
    expect(accountEligible(s, account, { ...tab, baseUrl: 'https://other.example' }, origin + '/app')).toBe(false)
    expect(accountEligible(s, account, tab, 'https://login.example/')).toBe(false)
  })
})

describe('strict manifest and file paths', () => {
  it('accepts the narrowly scoped MAIN and isolated scripts with explicit storage only', () => {
    const value = parseManifest(JSON.stringify({ ...manifest, permissions: ['storage'], content_scripts: [
      ...manifest.content_scripts, { matches: [origin + '/app'], css: ['style.css'], run_at: 'document_start' }, { matches: [origin + '/app/*'], js: ['bridge.js'], run_at: 'document_idle' }
    ] }), parseScope(scope))
    expect(value.version).toBe('1.0.0')
    expect(value.files).toEqual(['bridge.js','early.js','style.css'])
    expect(value.permissions).toEqual(['storage'])
  })
  it('rejects unsafe API, missing key and ambiguous JSON, not just malformed JSON', () => {
    const invalid = [
      {...manifest, manifest_version: 2}, {...manifest, key: ''}, {...manifest, permissions: ['cookies']}, {...manifest, permissions: ['storage','storage']}, {...manifest, optional_permissions: []}, {...manifest, host_permissions: [origin + '/*']},
      {...manifest, background: { service_worker: 'worker.js' }}, {...manifest, externally_connectable: { matches: [origin + '/*'] }}, {...manifest, action: {}}, {...manifest, update_url: 'https://unknown.example/update'},
      {...manifest, content_scripts: [{ ...manifest.content_scripts[0], matches: ['<all_urls>'] }]}, {...manifest, content_scripts: [{ ...manifest.content_scripts[0], matches: ['https://*.example/*'] }]},
      {...manifest, content_scripts: [{ ...manifest.content_scripts[0], matches: [origin + '/*'] }]}, {...manifest, content_scripts: [{ ...manifest.content_scripts[0], all_frames: true }]},
      {...manifest, content_scripts: [{ ...manifest.content_scripts[0], match_about_blank: true }]}, {...manifest, content_scripts: [{ ...manifest.content_scripts[0], js: ['../bad.js'] }]},
      {...manifest, content_scripts: [{ ...manifest.content_scripts[0], world: 'UNRECOGNIZED' }]}, {...manifest, content_scripts: [{ ...manifest.content_scripts[0], js: [] }]}
    ]
    for (const item of invalid) expect(() => parseManifest(JSON.stringify(item), parseScope(scope))).toThrow()
    expect(() => parseManifest(JSON.stringify(manifest).replace('"version":"1.0.0"', '"version":"1.0.0","version":"2"'), parseScope(scope))).toThrow()
  })
  it('validates portable file paths independently of OS', () => {
    expect(safePackagePath('assets/bridge.js')).toBe(true)
    for (const p of ['../x.js', '/x.js', 'C:/x.js', 'a\\b.js', 'a//b.js', 'a/./b.js', 'aux.js', 'a/NUL.txt', 'a/COM1.js', 'a/b. ', 'a/b:stream', 'a/漢.js', 'a/x.exe', 'a/../b.js']) expect(safePackagePath(p)).toBe(false)
  })
})

describe('telemetry disclosure and owner preferences', () => {
  it('does not claim absence of collection when unknown; identified requires known details', () => {
    expect(parseDisclosure(disclosure)).toEqual(disclosure)
    expect(parseDisclosure({status:'unknown',transfers:[]})).toEqual({status:'unknown', transfers:[]})
    expect(parseDisclosure({status:'none-identified',transfers:[]})).toEqual({status:'none-identified',transfers:[]})
    for (const item of [{status:'identified',transfers:[]},{status:'none-identified',transfers:disclosure.transfers},{status:'none',transfers:[]}, {...disclosure,transfers:[{...disclosure.transfers[0],endpoint:'http://metrics.example/a'}]}, {...disclosure,transfers:[{...disclosure.transfers[0],endpoint:'https://user@metrics.example/a'}]}]) expect(() => parseDisclosure(item)).toThrow()
  })
  it('allows identified loopback telemetry only in an explicitly isolated fixture', () => {
    const local={status:'identified',transfers:[{endpoint:'http://127.0.0.1:50123/telemetry',categories:['synthetic']}]}
    expect(()=>parseDisclosure(local)).toThrow()
    expect(parseDisclosure(local,true)).toEqual(local)
    expect(()=>parseDisclosure({...local,transfers:[{...local.transfers[0],endpoint:'http://localhost:50123/telemetry'}]},true)).toThrow()
    expect(()=>parseDescriptor({...descriptor,disclosure:local})).toThrow()
    expect(parseDescriptor({...descriptor,disclosure:local},true).disclosure).toEqual(local)
  })
  it('compares normalized disclosure independent of category order', () => {
    const transfer = {...disclosure.transfers[0], categories:['a','b']}
    expect(disclosureChanged(parseDisclosure({status:'identified',transfers:[transfer]}), parseDisclosure({status:'identified',transfers:[{...transfer,categories:['b','a']}]}))).toBe(false)
    expect(disclosureChanged(parseDisclosure(disclosure), parseDisclosure({status:'unknown',transfers:[]}))).toBe(true)
    expect(disclosureChanged(parseDisclosure(disclosure), parseDisclosure({...disclosure,transfers:[{...disclosure.transfers[0],endpoint:'https://different.example/data'}]}))).toBe(true)
  })
  it('grants default off and distinguishes desired from effective status', () => {
    const state = { installed: true, globalEnabled: true, accountEnabled: true, eligible: true, running: true, approvedPolicyDigest: digest, policyDigest: digest, native: 'active' as const }
    expect(effectiveStatus(state)).toBe('active')
    expect(effectiveStatus({...state,globalEnabled:false})).toBe('global-off')
    expect(effectiveStatus({...state,accountEnabled:false})).toBe('account-off')
    expect(effectiveStatus({...state,approvedPolicyDigest:null})).toBe('review-required')
    expect(effectiveStatus({...state,policyDigest:'b'.repeat(64)})).toBe('review-required')
    expect(effectiveStatus({...state,eligible:false})).toBe('outside-game')
    expect(effectiveStatus({...state,running:false})).toBe('pending')
    expect(effectiveStatus({...state,native:'error'})).toBe('error')
    expect(effectiveStatus({...state,installed:false})).toBe('not-installed')
  })
  it('accepts only a known shape, no URL, path, raw payload or loose ID at IPC boundary', () => {
    expect(parseCommand({kind:'list'})).toEqual({kind:'list'})
    expect(parseCommand({kind:'setGlobal',id,enabled:true})).toEqual({kind:'setGlobal',id,enabled:true})
    expect(parseCommand({kind:'setAccount',id,accountId,enabled:true,acknowledgedPolicyDigest:digest})).toMatchObject({kind:'setAccount',enabled:true})
    expect(parseCommand({kind:'setAccount',id,accountId,enabled:false})).toMatchObject({kind:'setAccount',enabled:false})
    for (const item of [{kind:'list',url:'https://evil.test'}, {kind:'load',path:'C:/tmp'}, {kind:'setGlobal',id:'__proto__',enabled:true}, {kind:'setAccount',id,accountId,enabled:true}, {kind:'setAccount',id,accountId:'A',enabled:true,acknowledgedPolicyDigest:digest}, {kind:'setAccount',id,accountId,enabled:'true',acknowledgedPolicyDigest:digest}, {kind:'setAccount',id,accountId,enabled:false,acknowledgedPolicyDigest:digest}]) expect(() => parseCommand(item)).toThrow()
  })
  it('validates curated metadata without granting installation or activation', () => {
    expect(parseDescriptor(descriptor).id).toBe(id)
    for (const item of [{...descriptor,id:'z'.repeat(32)}, {...descriptor,digest:'xyz'}, {...descriptor,bytes:0},{...descriptor,bytes:999999999},{...descriptor,engineMajor:0},{...descriptor,gameId:'__proto__'},{...descriptor,unknown:true}]) expect(() => parseDescriptor(item)).toThrow()
  })
})
