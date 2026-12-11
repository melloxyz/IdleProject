import { describe, expect, it } from 'vitest'
import { emptySnapshot, applyAction, exportMetadata } from './workspace'
import { decodeWorkspace, decodeGameList } from './workspaceDocument'

const state = applyAction(applyAction(emptySnapshot(), { type: 'tab/create', id: 'tab-a', name: 'Game', baseUrl: 'https://example.com' }), { type: 'account/create', tabId: 'tab-a', id: 'acc-a' })
const running = applyAction(state, { type: 'account/setStatus', id: 'acc-a', status: 'running' })
const clone = () => structuredClone(running)

describe('strict workspace documents', () => {
  it('round trips current disk state and metadata export', () => {
    expect(decodeWorkspace(running, 'disk')).toEqual(running)
    const imported = decodeWorkspace(exportMetadata(running), 'import')
    expect(Object.keys(imported.accounts)).not.toContain('acc-a')
    expect(Object.values(imported.accounts)[0].status).toBe('closed')
  })
  it('accepts an empty valid workspace, not malformed or future documents', () => {
    expect(decodeWorkspace(emptySnapshot(), 'disk')).toEqual(emptySnapshot())
    for (const raw of [null, {}, { version: 2, tabs: [], accounts: {} }, { version: 1, tabs: [], accounts: [] }]) {
      expect(() => decodeWorkspace(raw, 'disk')).toThrow()
    }
  })
  it.each([
    (s: typeof running) => { s.tabs.push(s.tabs[0]) },
    (s: typeof running) => { s.tabs[0].accountOrder.push('acc-a') },
    (s: typeof running) => { s.tabs[0].accountOrder = [] },
    (s: typeof running) => { s.tabs[0].accountOrder = ['missing'] },
    (s: typeof running) => { s.tabs[0].activeAccountId = 'missing' },
    (s: typeof running) => { s.accounts['acc-a'].id = 'other' },
    (s: typeof running) => { s.accounts['acc-a'].url = 'file:///secret' },
    (s: typeof running) => { s.accounts['acc-a'].zoomFactor = 100 },
    (s: typeof running) => { s.accounts['acc-a'].freeBounds = { x: NaN, y: 0, w: 1, h: 1 } },
    (s: typeof running) => { s.windowBounds = { x: 0, y: 0, width: -1, height: 700 } },
    (s: typeof running) => { s.accounts['acc-a'].status = 'oops' as never },
    (s: typeof running) => { s.accounts['acc-a'].homeUrl = 'javascript:alert(1)' }
  ])('rejects malformed record %# without partial import', mutate => {
    const data = clone()
    mutate(data)
    expect(() => decodeWorkspace(data, 'disk')).toThrow()
    expect(() => decodeWorkspace(data, 'import')).toThrow()
  })
  it('preserves orphan metadata from legacy non-wipe deletion but does not run orphan sessions', () => {
    const data = applyAction(running, { type: 'tab/delete', id: 'tab-a', wipeAccounts: false })
    const restored = decodeWorkspace(data, 'disk')
    expect(restored.accounts['acc-a'].status).toBe('closed')
    expect(restored.accounts['acc-a'].id).toBe('acc-a')
  })
  it('never imports startup or running state', () => {
    const data = { ...running, launchAtStartup: true }
    const imported = decodeWorkspace(data, 'import')
    expect(imported.launchAtStartup).toBe(false)
    expect(Object.keys(imported.accounts)).not.toContain('acc-a')
    expect(Object.values(imported.accounts)[0].status).toBe('closed')
    expect(imported.lastRunningAccountIds).toEqual([])
  })
  it('rejects an entire mixed-validity game list', () => {
    const valid = { version: 1, kind: 'game-list', tabs: [{ name: 'Game', baseUrl: 'https://example.com' }] }
    expect(decodeGameList(valid)).toHaveLength(1)
    expect(() => decodeGameList({ ...valid, tabs: [...valid.tabs, { name: 'Bad', baseUrl: 'file:///secret' }] })).toThrow()
  })
})
