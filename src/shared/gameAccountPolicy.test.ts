import { describe, expect, it } from 'vitest'
import { GameAccountLimit, GameSessionLimits, gameAccountPolicy } from './gameAccountPolicy'
import { applyAction, emptySnapshot, parseSnapshot, snapshotFromImport } from './workspace'

const idle = 'https://pokeidle.io/'
const afk = 'https://pokeafk.io/'
const moon = 'https://idlepokemoon.com.br/login'
const other = 'https://other.example/'

function workspaceWithFour() {
  let snapshot = emptySnapshot()
  snapshot = applyAction(snapshot, { type: 'tab/create', id: 'idle', name: 'Idle', baseUrl: idle })
  snapshot = applyAction(snapshot, { type: 'tab/create', id: 'alias', name: 'Alias', baseUrl: 'https://www.pokeidle.io/play' })
  snapshot = applyAction(snapshot, { type: 'tab/create', id: 'other', name: 'Other', baseUrl: other })
  for (const id of ['a', 'b', 'c', 'd']) {
    snapshot = applyAction(snapshot, { type: 'account/create', tabId: 'idle', id })
  }
  return snapshot
}

describe('configured game accounts', () => {
  it('counts accounts across separate tabs, alternate URLs and archived tabs', () => {
    const snapshot = applyAction(workspaceWithFour(), { type: 'tab/close', id: 'idle' })
    expect(() => applyAction(snapshot, { type: 'account/create', tabId: 'alias' })).toThrow(GameAccountLimit)
    expect(() => applyAction(snapshot, { type: 'account/create', tabId: 'other', url: idle })).toThrow(GameAccountLimit)
    expect(applyAction(snapshot, { type: 'account/create', tabId: 'other', id: 'afk', url: afk }).accounts.afk.homeUrl).toBe(afk)
    expect(Object.keys(snapshot.accounts)).toHaveLength(4)
  })

  it('checks a URL configured in an existing profile without deleting other accounts', () => {
    const snapshot = applyAction(workspaceWithFour(), { type: 'account/create', tabId: 'other', id: 'guest' })
    expect(() => applyAction(snapshot, { type: 'account/setUrl', id: 'guest', url: idle })).toThrow(GameAccountLimit)
    expect(applyAction(snapshot, { type: 'account/setUrl', id: 'a', url: `${idle}play` }).accounts.a.url).toBe(`${idle}play`)
    expect(snapshot.accounts.guest.url).toBe(other)
  })

  it('allows opening an existing legacy workspace but refuses importing an over-limit document', () => {
    const snapshot = workspaceWithFour()
    const extra = { ...snapshot.accounts.a, id: 'legacy' }
    const raw = { ...snapshot, accounts: { ...snapshot.accounts, legacy: extra } }
    const legacy = parseSnapshot(raw)
    expect(legacy.accounts.legacy).toMatchObject({ id: 'legacy', homeUrl: idle })
    expect(() => snapshotFromImport(raw)).toThrow(GameAccountLimit)
    expect(() => applyAction(legacy, { type: 'account/create', tabId: 'alias' })).toThrow(GameAccountLimit)
  })

  it('uses official hosts rather than matching lookalike domains', () => {
    expect(gameAccountPolicy('https://pokeidle.io./play')).toBe(gameAccountPolicy(idle))
    expect(gameAccountPolicy('http://www.pokeafk.io/play')).toBe(gameAccountPolicy(afk))
    expect(gameAccountPolicy('https://pokeidle.io.example.org/play')).toBeUndefined()
    expect(gameAccountPolicy('https://pokeafk.com/')).toBeUndefined()
  })

  it('allows four saved Idle Poke Moon profiles because its published limit is for active sessions', () => {
    let snapshot = applyAction(emptySnapshot(), { type: 'tab/create', id: 'moon', name: 'Idle Poke Moon', baseUrl: moon })
    for (const id of ['m1', 'm2', 'm3', 'm4']) {
      snapshot = applyAction(snapshot, { type: 'account/create', tabId: 'moon', id })
    }
    expect(Object.keys(snapshotFromImport(snapshot).accounts)).toHaveLength(4)
  })
})

describe('live game sessions', () => {
  it('allows three Idle Poke Moon sessions and rejects the fourth across login URLs', () => {
    const limits = new GameSessionLimits()
    for (const id of [1, 2, 3]) limits.reserve(String(id), id, moon)
    expect(() => limits.reserve('4', 4, `${moon}?ref=example`)).toThrow(GameAccountLimit)
    expect(() => limits.reserve('4', 4, idle)).not.toThrow()
    limits.release(1)
    expect(() => limits.reserve('5', 5, moon)).not.toThrow()
  })
  it('reserves the fourth slot before load, rejects the fifth and keeps games independent', () => {
    const limits = new GameSessionLimits()
    for (const id of [1, 2, 3, 4]) limits.reserve(String(id), id, idle)
    expect(() => limits.reserve('5', 5, idle)).toThrow(GameAccountLimit)
    expect(() => limits.reserve('5', 5, afk)).not.toThrow()
    limits.stop(4)
    expect(() => limits.reserve('6', 6, idle)).not.toThrow()
    limits.release(1)
    expect(() => limits.reserve('7', 7, idle)).not.toThrow()
  })

  it('keeps the old slot while navigating and releases it only after committing a different game', () => {
    const limits = new GameSessionLimits()
    for (const id of [1, 2, 3, 4]) limits.commit(String(id), id, idle)
    limits.reserve('4', 4, other)
    expect(() => limits.check('5', 5, idle)).toThrow(GameAccountLimit)
    limits.stop(4)
    expect(() => limits.check('5', 5, idle)).toThrow(GameAccountLimit)
    limits.commit('4', 4, other)
    expect(() => limits.check('5', 5, idle)).not.toThrow()
  })

  it('denies a second pokeAFK page in the same profile across redirects and popups', () => {
    const limits = new GameSessionLimits()
    limits.reserve('a', 1, afk)
    expect(() => limits.check('a', -1, afk)).toThrow(GameAccountLimit)
    limits.reserve('a', 2, other)
    expect(() => limits.reserve('a', 2, afk)).toThrow(GameAccountLimit)
    expect(() => limits.reserve('b', 3, afk)).not.toThrow()
    limits.release(1)
    expect(() => limits.reserve('a', 2, afk)).not.toThrow()
  })

  it('counts PokeIdle accounts once even when they have a popup', () => {
    const limits = new GameSessionLimits()
    for (const id of [1, 2, 3, 4]) limits.commit(String(id), id, idle)
    expect(() => limits.reserve('4', 8, idle)).not.toThrow()
    expect(() => limits.reserve('5', 5, idle)).toThrow(GameAccountLimit)
  })
})
