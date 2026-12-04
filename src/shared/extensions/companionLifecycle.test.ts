import { describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'
import { AccountGenerations } from '../../main/extensions/accountGenerations'
import type { Authority, ProjectedCapabilityBroker } from '../../main/extensions/capabilityBroker'
import { createPokeIdleCompanionBroker } from '../../main/extensions/pokeidle/provider'
import { PanelConsent } from '../../main/extensions/pokeidle/liveConsent'
import { AutomaticInventoryCache } from '../../main/extensions/pokeidle/automaticInventory'
import { AutomaticMarketCache } from '../../main/extensions/pokeidle/automaticMarket'
import { POKEIDLE_EXTENSION, POKEIDLE_ORIGIN } from '../../main/extensions/pokeidle/hud'
import type { CompanionHud } from './companion'

const a = 'a0b1c2d3-e4f5-4678-9abc-0123456789ab'
const b = 'b0b1c2d3-e4f5-4678-9abc-0123456789ab'
const digest = 'a'.repeat(64)
const replacementDigest = 'b'.repeat(64)
const raw = (level: string, profit = '25', state = 'cacando') => ({
  hud: { level, gold: '123', xp: '10 / 20' },
  hunt: { state, elapsed: '1:20', trainer: '5', trainerRate: '10/h', pokemon: '6', pokemonRate: '12/h',
    profit, profitRate: '30/h', kills: '7', killsRate: '14/h', captures: '8', capturesRate: '16/h' }
})
function deferred() {
  let finish!: (value: unknown) => void
  const promise = new Promise<unknown>(resolve => { finish = resolve })
  return { promise, finish }
}
function view(level: string) {
  const flags = { crashed: false, destroyed: false, loading: false, url: POKEIDLE_ORIGIN + '/app' }
  const execute = vi.fn<() => Promise<unknown>>(async () => raw(level))
  const contents = {
    isDestroyed: () => flags.destroyed, isCrashed: () => flags.crashed,
    isLoadingMainFrame: () => flags.loading, getURL: () => flags.url,
    executeJavaScriptInIsolatedWorld: execute
  } as unknown as WebContents
  return { contents, flags, execute }
}
function fixture() {
  const panel = new PanelConsent()
  const views = new Map([[a, view('42')], [b, view('84')]])
  const authorities = new Map<string, Authority>()
  let broker: ProjectedCapabilityBroker<CompanionHud>
  const generations = new AccountGenerations(id => broker.revokeAccount(id))
  const binding = (id: string) => {
    const v = views.get(id), generation = generations.resolve(id)
    return v && generation ? { contents: v.contents, generation: generation.generation } : null
  }
  broker = createPokeIdleCompanionBroker((extension, id) => {
    const source = binding(id)
    return extension === POKEIDLE_EXTENSION && source && panel.authority(id, source.contents, source.generation) !== null
      ? authorities.get(id) ?? null : null
  }, id => generations.resolve(id), binding)
  const activate = (id: string, revision = 1, sha = digest) => {
    const generation = generations.activate(id, POKEIDLE_ORIGIN).generation
    authorities.set(id, { digest: sha, origin: POKEIDLE_ORIGIN, revision, permissions: ['panel.render', 'game.state.read'] })
    expect(panel.allow(id, panel.open(id), views.get(id)!.contents, generation)).toBe(true)
    return broker.open(POKEIDLE_EXTENSION, id, sha)
  }
  return { panel, views, authorities, generations, broker, activate }
}

describe('PC7 cross-layer Companion lifecycle', () => {
  it('contains a timed-out native read without blocking a different account or accepting late data', async () => {
    vi.useFakeTimers()
    try {
      const f = fixture(), first = f.views.get(a)!, late = deferred()
      first.execute.mockReturnValueOnce(late.promise)
      const lease = f.activate(a)
      const pending = expect(f.broker.read(lease)).rejects.toThrow('extension-access-denied')
      await vi.advanceTimersByTimeAsync(2000)
      await pending
      await expect(f.broker.read(lease)).rejects.toThrow()
      const sameSource = f.activate(a, 2)
      await expect(f.broker.read(sameSource)).rejects.toThrow()
      expect(first.execute).toHaveBeenCalledTimes(1)
      f.broker.close(sameSource)
      const otherLease = f.activate(b)
      await expect(f.broker.read(otherLease)).resolves.toMatchObject({ level: 84, hunt: { status: 'ready' } })
      f.broker.close(otherLease)
      late.finish(raw('999'))
      await vi.advanceTimersByTimeAsync(0)
      const recovered = f.activate(a, 3)
      await expect(f.broker.read(recovered)).resolves.toMatchObject({ level: 42 })
      f.broker.close(recovered)
      expect(first.execute).toHaveBeenCalledTimes(2)
      expect(vi.getTimerCount()).toBe(0)
    } finally { vi.useRealTimers() }
  })

  it('rejects a late native result after account generation and package digest change', async () => {
    const f = fixture(), first = f.views.get(a)!, late = deferred()
    first.execute.mockReturnValueOnce(late.promise)
    const old = f.activate(a)
    const pending = expect(f.broker.read(old)).rejects.toThrow()
    const newView = view('55')
    f.views.set(a, newView)
    const replacement = f.activate(a, 2, replacementDigest)
    late.finish(raw('999'))
    await pending
    await expect(f.broker.read(old)).rejects.toThrow()
    expect(() => f.broker.open(POKEIDLE_EXTENSION, a, digest)).toThrow()
    await expect(f.broker.read(replacement)).resolves.toMatchObject({ level: 55 })
    f.broker.close(replacement)
  })

  it('rejects crashed, loading, destroyed and wrong-origin native sources before executing any read', async () => {
    for (const fault of ['crashed', 'loading', 'destroyed', 'origin'] as const) {
      const f = fixture(), source = f.views.get(a)!
      const lease = f.activate(a)
      if (fault === 'origin') source.flags.url = 'https://example.invalid/app'
      else source.flags[fault] = true
      await expect(f.broker.read(lease)).rejects.toThrow()
      expect(source.execute).not.toHaveBeenCalled()
      f.broker.close(lease)
    }
  })

  it('projects disconnection as stale with no retained HUD and recovers from a fresh view', async () => {
    const f = fixture(), first = f.views.get(a)!
    first.execute.mockResolvedValueOnce(raw('999', '777', 'caindo'))
    const old = f.activate(a)
    await expect(f.broker.read(old)).resolves.toMatchObject({
      status: 'unavailable', level: null, gold: null, xp: null,
      hunt: { status: 'stale', activity: 'disconnected', profit: { total: null, perHour: null } }
    })
    f.broker.close(old)
    f.views.set(a, view('43'))
    const fresh = f.activate(a, 2)
    await expect(f.broker.read(fresh)).resolves.toMatchObject({ level: 43, hunt: { status: 'ready' } })
    f.broker.close(fresh)
  })

  it('cannot repopulate inventory or RMT caches with a result from an invalidated account, package or grant', () => {
    const inventory = { status: 'partial' as const, rows: [{ name: 'Fixture potion', quantity: 3 }] }
    const market = { status: 'partial' as const, rows: [{ name: 'Fixture stone', gold: 25 }] }
    const original = { accountId: a, generation: 1, digest, revision: 1 }
    for (const replacement of [
      { ...original, accountId: b }, { ...original, generation: 2 },
      { ...original, digest: replacementDigest }, { ...original, revision: 2 }
    ]) {
      const inv = new AutomaticInventoryCache(), rmt = new AutomaticMarketCache()
      expect(inv.begin(original, 0)).toBe(true)
      expect(rmt.begin(original, 0)).toBe(true)
      inv.accept(original, inventory, 1); rmt.accept(original, market, 1)
      inv.clear(); rmt.clear()
      expect(inv.begin(replacement, 2)).toBe(true)
      expect(rmt.begin(replacement, 2)).toBe(true)
      inv.accept(original, inventory, 3); rmt.accept(original, market, 3)
      expect(inv.get(original, 3)).toBeNull(); expect(rmt.get(original, 3)).toBeNull()
      expect(inv.get(replacement, 3)).toBeNull(); expect(rmt.get(replacement, 3)).toBeNull()
      inv.accept(replacement, inventory, 4); rmt.accept(replacement, market, 4)
      expect(inv.get(replacement, 4)).toEqual({ inventory, ageSeconds: 0 })
      expect(rmt.get(replacement, 4)).toEqual({ market, ageSeconds: 0 })
      expect(inv.get(replacement, 30004)).toBeNull()
      expect(rmt.get(replacement, 120004)).toBeNull()
    }
  })
})
