import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateBaseline } from './performance-baseline-gate.mjs'

function baseline() {
  return [1, 2, 4, 8].map(count => ({
    count, cpu: 0.5, workingSetMiB: 400 + count * 90,
    gpuProcessCpu: 0.1, gpuProcessWorkingSetMiB: 64,
    minTicks: 40, hiddenTicks: 12,
    nativeCalls: { visible: 0, bounds: count, attach: 0, mute: 0, zoom: 0 }
  }))
}

test('accepts the measured core workload contract', () => {
  assert.doesNotThrow(() => validateBaseline(baseline()))
})
test('rejects missing sessions, invalid numbers and stalled timers', () => {
  assert.throws(() => validateBaseline(baseline().slice(0, 3)))
  for (const [field, value] of [['cpu', NaN], ['workingSetMiB', -1], ['gpuProcessCpu', null], ['minTicks', 19], ['hiddenTicks', 4]]) {
    const rows = baseline()
    rows[0][field] = value
    assert.throws(() => validateBaseline(rows), new RegExp(field))
  }
})
test('rejects redundant native operations and missing counters', () => {
  for (const key of ['visible', 'bounds', 'attach', 'mute', 'zoom']) {
    const rows = baseline()
    rows[3].nativeCalls[key]++
    assert.throws(() => validateBaseline(rows), new RegExp(key))
  }
  const rows = baseline()
  delete rows[0].nativeCalls.attach
  assert.throws(() => validateBaseline(rows), /attach/)
})
