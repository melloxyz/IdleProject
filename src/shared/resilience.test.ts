import { describe, expect, it, vi } from 'vitest'
import { RecoveryBudget, isNavigationFailure, diagnosticEntry } from './resilience'

describe('bounded crash recovery', () => {
  it('backs off three times and opens the circuit on fourth failure', () => {
    const budget = new RecoveryBudget()
    expect([0, 100, 200, 300].map(now => budget.failure('a', now))).toEqual([1000, 2000, 4000, null])
  })
  it('does not reset simply on page load; recovers after a quiet minute', () => {
    const budget = new RecoveryBudget()
    expect(budget.failure('a', 0)).toBe(1000)
    expect(budget.failure('a', 59000)).toBe(2000)
    expect(budget.failure('a', 119000)).toBe(1000)
  })
  it('isolates accounts and resets on explicit close', () => {
    const budget = new RecoveryBudget()
    budget.failure('a', 0)
    expect(budget.failure('b', 0)).toBe(1000)
    budget.reset('a')
    expect(budget.failure('a', 1)).toBe(1000)
  })
  it('ignores cancelled navigation but recognizes genuine main-frame failures', () => {
    expect(isNavigationFailure(-3, true)).toBe(false)
    expect(isNavigationFailure(-105, false)).toBe(false)
    expect(isNavigationFailure(-105, true)).toBe(true)
  })
  it('creates allowlisted diagnostics without error text, URL, or IDs', () => {
    const event = diagnosticEntry('game-load-failed', -105, new Date('2026-01-01T00:00:00Z'))
    expect(event).toEqual({ at: '2026-01-01T00:00:00.000Z', event: 'game-load-failed', diagnosticId: 'GAME-001', severity: 'warning', code: -105 })
    expect(diagnosticEntry('game-load-failed', 'https://secret.example/?token=x')).not.toHaveProperty('code')
    expect(diagnosticEntry('invalid' as never, 1)).toBeNull()
  })
  it('works with deterministic clock', () => {
    vi.useFakeTimers()
    try { const budget = new RecoveryBudget(); expect(budget.failure('a')).toBe(1000); vi.advanceTimersByTime(60000); expect(budget.failure('a')).toBe(1000) } finally { vi.useRealTimers() }
  })
})
