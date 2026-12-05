import { describe, expect, it } from 'vitest'
import { DIAGNOSTIC_EVENTS, diagnosticEntry } from './resilience'
import { diagnosticDefinition, marketplaceDiagnostic, extensionDiagnostic, updateDiagnostic, DiagnosticThrottle } from './diagnosticCodes'

describe('F1 diagnostic contract', () => {
  it('assigns unique stable identifiers and recovery policies to every allowed event', () => {
    const definitions = DIAGNOSTIC_EVENTS.map(diagnosticDefinition)
    expect(definitions.every(Boolean)).toBe(true)
    expect(new Set(definitions.map(d => d?.id)).size).toBe(DIAGNOSTIC_EVENTS.length)
    expect(diagnosticDefinition('game-load-failed')).toMatchObject({id:'GAME-001', recovery:'retry-game'})
    expect(diagnosticDefinition('main-fatal')).toMatchObject({severity:'fatal', recovery:'restart-app'})
    expect(diagnosticDefinition('__proto__')).toBeNull()
  })
  it('serializes only known structured metadata, never arbitrary error values', () => {
    const entry = diagnosticEntry('game-load-failed', {url:'https://private.test', token:'secret'}, new Date(0))
    expect(entry).toEqual({at:new Date(0).toISOString(),event:'game-load-failed',diagnosticId:'GAME-001',severity:'warning'})
    expect(diagnosticEntry('invalid' as never, 'secret')).toBeNull()
  })
  it('distinguishes errors from cancellation and normal offline cache', () => {
    expect(marketplaceDiagnostic('expired')).toBe('marketplace-expired')
    expect(marketplaceDiagnostic('rejected')).toBe('marketplace-rejected')
    expect(marketplaceDiagnostic('offline-fresh')).toBeNull()
    expect(extensionDiagnostic('cancelled')).toBeNull()
    expect(extensionDiagnostic('unavailable')).toBe('extension-unavailable')
    expect(updateDiagnostic({phase:'error',retry:'download'})).toBe('update-download-failed')
    expect(updateDiagnostic({phase:'current'})).toBeNull()
  })
  it('bounds repeated noisy errors without suppressing distinct or recovery events', () => {
    const gate = new DiagnosticThrottle()
    expect(gate.allow('metrics-failed',0)).toBe(true)
    expect(gate.allow('metrics-failed',1)).toBe(false)
    expect(gate.allow('ipc-rejected',1)).toBe(true)
    expect(gate.allow('metrics-failed',30000)).toBe(true)
    expect(gate.allow('game-recovered',1)).toBe(true)
    expect(gate.allow('game-recovered',2)).toBe(true)
  })
})
