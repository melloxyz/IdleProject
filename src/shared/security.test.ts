import { describe, expect, it } from 'vitest'
import { isSafeId, isWebUrl, isGameNavigation, isTrustedShell, allowsGamePermission } from './security'
import { validateAction, validateNavigation, validateStage, validateAccountId, validateCommand } from './ipcValidation'
import { applyAction, emptySnapshot, parseSnapshot } from './workspace'
import { partitionForAccount, isAccountPartition } from './partition'

const state = applyAction(applyAction(emptySnapshot(), { type: 'tab/create', id: 'tab-1', name: 'Game', baseUrl: 'https://example.com' }), { type: 'account/create', tabId: 'tab-1', id: 'account-1' })
const r = { x: 0, y: 0, width: 800, height: 600 }

describe('security boundaries', () => {
  it.each(['file:///C:/secret', 'javascript:alert(1)', 'data:text/html,x', 'https://user:pass@example.com', 'https://example.com\\evil', 'https://example.com/\nfoo', 'about:blank'])('rejects unsafe web URL %s', (url) => expect(isWebUrl(url)).toBe(false))
  it('accepts web URLs and normalizes typed hosts only when requested', () => {
    expect(isWebUrl('https://example.com/path')).toBe(true)
    expect(isWebUrl('http://127.0.0.1:8080')).toBe(true)
    expect(isWebUrl('example.com', true)).toBe(true)
    expect(isWebUrl('example.com')).toBe(false)
  })
  it('allows blank OAuth popups and safe iframe document types only', () => {
    expect(isGameNavigation('about:blank', true)).toBe(true)
    expect(isGameNavigation('about:blank', false)).toBe(false)
    expect(isGameNavigation('data:text/html,x', false, true)).toBe(true)
    expect(isGameNavigation('file:///secret', true, true)).toBe(false)
  })
  it('trusts only exact shell document and top frame in owned webContents', () => {
    const url = 'file:///C:/app/out/renderer/index.html'
    expect(isTrustedShell(url, url, true, true)).toBe(true)
    expect(isTrustedShell(url + '#settings', url, true, true)).toBe(true)
    expect(isTrustedShell(url + '?x=1', url, true, true)).toBe(false)
    expect(isTrustedShell(url + '.evil', url, true, true)).toBe(false)
    expect(isTrustedShell(url, url, false, true)).toBe(false)
    expect(isTrustedShell(url, url, true, false)).toBe(false)
  })
  it('denies sensitive site permissions and permits top-level fullscreen', () => {
    expect(allowsGamePermission('fullscreen', 'https://example.com', true)).toBe(true)
    expect(allowsGamePermission('fullscreen', 'https://example.com', false)).toBe(false)
    for (const permission of ['media', 'clipboard-read', 'openExternal', 'notifications', 'usb', 'display-capture', 'unknown']) {
      expect(allowsGamePermission(permission, 'https://example.com', true)).toBe(false)
    }
  })
  it.each(['__proto__', 'constructor', 'prototype', '../escape', 'a/b', 'a\\b', '', 'x'.repeat(129)])('rejects unsafe ID %s', (id) => expect(isSafeId(id)).toBe(false))
  it('rejects unsafe imported partition IDs and local file URLs', () => {
    const invalid = JSON.parse(JSON.stringify(state))
    invalid.accounts['__proto__'] = { ...state.accounts['account-1'], id: '__proto__' }
    Object.defineProperty(invalid.accounts, '__proto__', { value: { ...state.accounts['account-1'], id: '__proto__' }, enumerable: true })
    invalid.accounts['account-1'].url = 'file:///secret'
    const parsed = parseSnapshot(invalid)
    expect(Object.hasOwn(parsed.accounts, '__proto__')).toBe(false)
    expect(Object.hasOwn(parsed.accounts, 'account-1')).toBe(false)
    expect(() => partitionForAccount('../escape')).toThrow()
    expect(isAccountPartition('persist:idleproject-account-../escape')).toBe(false)
  })
  it('accepts legitimate renderer actions', () => {
    for (const action of [
      { type: 'tab/create', name: 'New', baseUrl: 'example.org' },
      { type: 'account/create', tabId: 'tab-1', name: 'Player' },
      { type: 'account/setStatus', id: 'account-1', status: 'running' },
      { type: 'account/setZoom', id: 'account-1', zoomFactor: 0.4 },
      { type: 'account/setFreeBounds', id: 'account-1', bounds: { x: 0.8, y: 0, w: 0.4, h: 0.4 } },
      { type: 'prefs/shortcut', command: 'tab-new', chord: null },
      { type: 'account/stopFarm' }
    ]) expect(validateAction(action, state)).toBe(true)
  })
  it.each([
    { type: 'unknown' }, { type: 'account/delete', id: 'missing' },
    { type: 'account/delete', id: '__proto__' },
    { type: 'account/create', tabId: 'tab-1', id: 'account-1' },
    { type: 'tab/create', name: 'x', baseUrl: 'file:///secret' },
    { type: 'account/setUrl', id: 'account-1', url: 'javascript:alert(1)' },
    { type: 'account/setZoom', id: 'account-1', zoomFactor: Infinity },
    { type: 'account/setMuted', id: 'account-1', muted: 'yes' },
    { type: 'prefs/theme', theme: 'invalid' },
    { type: 'account/touch', id: 'account-1', at: 1 },
    { type: 'window/bounds', bounds: r },
    { type: 'account/stopFarm', extra: true }
  ])('rejects invalid or main-only action %#', (action) => expect(validateAction(action, state)).toBe(false))
  it('limits reorders to unique IDs belonging to the target', () => {
    expect(validateAction({ type: 'account/reorder', tabId: 'tab-1', orderedIds: ['account-1'] }, state)).toBe(true)
    expect(validateAction({ type: 'account/reorder', tabId: 'tab-1', orderedIds: ['account-1', 'account-1'] }, state)).toBe(false)
    expect(validateAction({ type: 'tab/reorder', orderedIds: ['missing'] }, state)).toBe(false)
  })
  it('validates every navigation target and command', () => {
    expect(validateNavigation({ kind: 'load', accountId: 'account-1', url: 'example.com' }, state)).toBe(true)
    expect(validateNavigation({ kind: 'reload-tab', tabId: 'tab-1' }, state)).toBe(true)
    expect(validateNavigation({ kind: 'home', accountId: 'missing' }, state)).toBe(false)
    expect(validateNavigation({ kind: 'load', accountId: 'account-1', url: 'data:text/html,x' }, state)).toBe(false)
    expect(validateNavigation({ kind: 'bogus', accountId: 'account-1' }, state)).toBe(false)
    expect(validateAccountId('account-1', state)).toBe(true)
    expect(validateAccountId('constructor', state)).toBe(false)
    expect(validateCommand('window', 'isMaximized')).toBe(true)
    expect(validateCommand('update', 'quit')).toBe(false)
  })
  it('rejects unbounded, duplicate or malformed native view geometry', () => {
    const panel = { accountId: 'account-1', frame: r, marquee: r, contents: r }
    const report = { stage: r, overlayOpen: false, chromeEditable: false, panels: [panel] }
    expect(validateStage(report)).toBe(true)
    expect(validateStage({ ...report, stage: { ...r, width: NaN } })).toBe(false)
    expect(validateStage({ ...report, panels: [panel, panel] })).toBe(false)
    expect(validateStage({ ...report, panels: [{ ...panel, contents: { ...r, width: 99999999 } }] })).toBe(false)
    expect(validateStage({ ...report, overlayOpen: 'false' })).toBe(false)
  })
})
