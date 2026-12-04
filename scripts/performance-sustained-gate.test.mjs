import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeSustained } from './performance-sustained-gate.mjs'

function report() {
  return { schemaVersion: 1, sessionCount: 4, phases: ['visible', 'hidden'].map(name => ({
    name, elapsedMs: 120500, minTicks: 1200, metricsMessagesSent: name === 'visible' ? 120 : 0,
    samples: Array.from({ length: 120 }, (_, i) => ({ cpu: 0.5, workingSetMiB: 700 + i / 10, ipcMs: 2, delayMs: 1 }))
  })) }
}

test('summarizes complete sustained phases and separates IPC from memory growth', () => {
  const [visible, hidden] = summarizeSustained(report())
  assert.equal(visible.name, 'visible')
  assert.equal(hidden.name, 'hidden')
  assert.equal(visible.ipcP95Ms, 2)
  assert.ok(Math.abs(visible.workingSetDeltaMiB - 10.8) < 0.00001)
  assert.equal(visible.workingSetPeakMiB, 711.9)
})
test('rejects truncated, reordered or non-finite samples', () => {
  const partial = report()
  partial.phases[0].samples.pop()
  assert.throws(() => summarizeSustained(partial), /samples/)
  const invalid = report()
  invalid.phases[0].samples[0].cpu = null
  assert.throws(() => summarizeSustained(invalid), /cpu/)
  const reversed = report()
  reversed.phases.reverse()
  assert.throws(() => summarizeSustained(reversed), /phase/)
})
test('rejects shortened runs, stalled background timers and hidden UI messages', () => {
  for (const [field, value] of [['elapsedMs', 1000], ['minTicks', 30], ['metricsMessagesSent', 1]]) {
    const invalid = report()
    invalid.phases[1][field] = value
    assert.throws(() => summarizeSustained(invalid), new RegExp(field))
  }
})
