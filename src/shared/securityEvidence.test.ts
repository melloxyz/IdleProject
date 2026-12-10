import { trustedContentsSender } from '../main/securityPolicy'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { coreSecurityEvidence, isolationEvidence, webPreferencesEvidence } from './securityEvidence'

const expected = { cookies: ['fake-cookie-a', 'fake-cookie-b'], localStorage: ['fake-local-a', 'fake-local-b'], sessionStorage: ['fake-session-a', 'fake-session-b'] } as const
const secure = { sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false }

describe('AS1 sanitized security evidence', () => {
  it('reports exact independent values without echoing any marker', () => {
    const result = isolationEvidence(expected, expected)
    expect(result).toEqual({ ok: true, checks: [
      { id: 'isolation.cookies', status: 'pass' },
      { id: 'isolation.local-storage', status: 'pass' },
      { id: 'isolation.session-storage', status: 'pass' }
    ] })
    expect(JSON.stringify(result)).not.toContain('fake-')
  })
  it('fails for missing, swapped, copied or mismatched values, including unequal but incorrect session markers', () => {
    const result = isolationEvidence({ cookies: [undefined, expected.cookies[1]], localStorage: [expected.localStorage[1], expected.localStorage[0]], sessionStorage: ['other-a', 'other-b'] }, expected)
    expect(result.ok).toBe(false)
    expect(result.checks.every(c => c.status === 'fail')).toBe(true)
    expect(JSON.stringify(result)).not.toMatch(/fake-|other-/)
  })
  it('rejects a fixture that accidentally uses identical or empty expected markers', () => {
    const invalid = { ...expected, cookies: ['same', 'same'], localStorage: ['', ''] } as const
    const result = isolationEvidence(invalid, invalid)
    expect(result.ok).toBe(false)
    expect(result.checks.map(c => c.status)).toEqual(['fail', 'fail', 'pass'])
  })
  it('requires all explicit hardening flags and the correct preload boundary', () => {
    expect(webPreferencesEvidence(secure, 'game').ok).toBe(true)
    expect(webPreferencesEvidence({ ...secure, preload: '/synthetic/path' }, 'shell', '/synthetic/path').ok).toBe(true)
    expect(webPreferencesEvidence({ ...secure, preload: '/synthetic/path' }, 'popup').ok).toBe(false)
    expect(webPreferencesEvidence({ ...secure, preload: '/wrong' }, 'shell', '/synthetic/path').ok).toBe(false)
    expect(webPreferencesEvidence(secure, 'shell').ok).toBe(false)
  })
  it('fails closed for missing or incorrectly typed flags, without exposing arbitrary preference values', () => {
    const result = webPreferencesEvidence({ ...secure, sandbox: undefined, nodeIntegration: 'false', preload: 'fake-private-path' }, 'game')
    expect(result.ok).toBe(false)
    expect(result.checks.filter(c => c.status === 'fail').map(c => c.id)).toEqual(['game.sandbox', 'game.node-integration', 'game.preload'])
    expect(JSON.stringify(result)).not.toContain('fake-private-path')
  })
})

// Static guard for the real constructors. Runtime probes separately verify behavior.
function preferenceContracts(path: string): Record<string, unknown>[] {
  const source = ts.createSourceFile(path, readFileSync(new URL(path, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true)
  const result: Record<string, unknown>[] = []
  function visit(node: ts.Node): void {
    if (ts.isPropertyAssignment(node) && node.name.getText(source) === 'webPreferences') {
      if (!ts.isObjectLiteralExpression(node.initializer)) throw new Error('Nonliteral webPreferences needs security review')
      const prefs: Record<string, unknown> = Object.create(null)
      for (const prop of node.initializer.properties) {
        if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) throw new Error('Unreviewed preference property')
        const key = prop.name.text
        if (Object.hasOwn(prefs, key)) throw new Error('Duplicate security preference')
        const value = prop.initializer
        prefs[key] = value.kind === ts.SyntaxKind.TrueKeyword ? true : value.kind === ts.SyntaxKind.FalseKeyword ? false : value.getText(source)
      }
      result.push(prefs)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return result
}

describe('AS1 explicit constructor contracts', () => {
  it('keeps the trusted shell, native game view, pop-out and recursive popup preferences hardened', () => {
    const shell = preferenceContracts('../main/index.ts')
    const views = preferenceContracts('../main/views.ts')
    const popups = preferenceContracts('../main/securityPolicy.ts')
    expect([shell.length, views.length, popups.length]).toEqual([1, 2, 1])
    expect(webPreferencesEvidence(shell[0], 'shell', 'preloadPath').ok).toBe(true)
    for (const prefs of views) expect(webPreferencesEvidence(prefs, 'game').ok).toBe(true)
    expect(webPreferencesEvidence(popups[0], 'popup').ok).toBe(true)
  })
})

describe('AS1 core evidence aggregation', () => {
  it('never treats missing, errored or failed required scenarios as passing', () => {
    const result = coreSecurityEvidence(['core.shell-csp'], { id: 'core.game-frame', status: 'fail' })
    expect(result.ok).toBe(false)
    expect(result.checks).toContainEqual({ id: 'core.shell-csp', status: 'pass' })
    expect(result.checks).toContainEqual({ id: 'core.game-frame', status: 'fail' })
    expect(result.checks).toContainEqual({ id: 'core.popup-policy', status: 'not-run' })
    expect(coreSecurityEvidence([], { id: 'core.foreign-ipc', status: 'error' }).checks).toContainEqual({ id: 'core.foreign-ipc', status: 'error' })
  })
  it('passes only when every known required scenario has actually completed', () => {
    const ids = coreSecurityEvidence([]).checks.map(check => check.id)
    expect(coreSecurityEvidence(ids).ok).toBe(true)
    expect(coreSecurityEvidence([...ids, ids[0]]).ok).toBe(false)
    expect(coreSecurityEvidence([...ids, 'unrecognized']).ok).toBe(false)
    expect(coreSecurityEvidence(ids, { id: ids[0], status: 'fail' }).ok).toBe(false)
  })
})

describe('AS1 real sender adapter contract', () => {
  const url = 'https://fixture.invalid/'
  const mainFrame = { url }
  const owner = { mainFrame, isDestroyed: () => false }
  type Sender = Parameters<typeof trustedContentsSender>[0]
  type Owner = Parameters<typeof trustedContentsSender>[1]
  const accepted = (senderFrame: unknown, sender: unknown, contents: unknown = owner) =>
    trustedContentsSender({ senderFrame, sender } as Sender, contents as Owner, url)
  it('accepts only the owned live main frame, even when a child has exactly the same URL', () => {
    expect(accepted(mainFrame, owner)).toBe(true)
    expect(accepted({ url }, owner)).toBe(false)
    expect(accepted(mainFrame, { ...owner })).toBe(false)
    expect(accepted(null, owner)).toBe(false)
    expect(accepted(mainFrame, owner, null)).toBe(false)
  })
  it('fails closed on disposed objects and throwing frame accessors', () => {
    const destroyed = { mainFrame, isDestroyed: () => true }
    expect(accepted(mainFrame, destroyed, destroyed)).toBe(false)
    const event = { sender: owner, get senderFrame() { throw new Error('disposed') } }
    expect(trustedContentsSender(event as unknown as Sender, owner as Owner, url)).toBe(false)
  })
})
