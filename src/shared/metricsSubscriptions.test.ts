import { describe, expect, it } from 'vitest'
import { shallow } from 'zustand/shallow'
import { selectAccountMetricLabels, selectAggregateMetricLabels } from './metricsDisplay'
import type { MetricsPayload } from './types'

const mib = 1024 * 1024
function sample(i: number, change = false): MetricsPayload {
  return {
    at: i * 1000,
    perAccount: {
      a: { cpu: change ? 2.1 : 0.21, memoryBytes: 100 * mib, lastActivityAt: i },
      b: { cpu: 0.22 + (i % 2) * 0.001, memoryBytes: 200 * mib, lastActivityAt: i }
    },
    aggregate: { cpu: 0.42, memoryBytes: 300 * mib, gpuCpu: null, gpuMemoryBytes: null, fps: null, uptimeMs: 7200000 + i * 1000 }
  }
}

describe('metric display subscriptions', () => {
  it('preserves existing formatting, missing-account defaults and GPU availability', () => {
    expect(selectAccountMetricLabels(null, 'a')).toEqual(['0.0%', '0 B'])
    expect(selectAccountMetricLabels(sample(0), 'missing')).toEqual(['0.0%', '0 B'])
    expect(selectAccountMetricLabels(sample(0), 'a')).toEqual(['0.2%', '100 MB'])
    expect(selectAggregateMetricLabels(null)).toEqual(['0.0%', '0 B', null, '0s'])
    const payload = sample(0)
    payload.aggregate.gpuCpu = 0
    payload.aggregate.gpuMemoryBytes = 0
    expect(selectAggregateMetricLabels(payload)).toEqual(['0.4%', '300 MB', '0.0% 0 B', '2h 0m'])
    payload.aggregate.gpuMemoryBytes = null
    expect(selectAggregateMetricLabels(payload)[2]).toBeNull()
  })

  it('invalidates only changed rendered labels across 120 fresh metric payloads', () => {
    const ids = ['a','b']
    let previous = sample(0)
    let oldInvalidations = 0
    let accountInvalidations = 0
    let aggregateInvalidations = 0
    for (let i = 1; i <= 120; i++) {
      const next = sample(i, i >= 60)
      if (!Object.is(previous, next)) oldInvalidations += ids.length + 1
      for (const id of ids) {
        if (!shallow(selectAccountMetricLabels(previous, id), selectAccountMetricLabels(next, id))) accountInvalidations++
      }
      if (!shallow(selectAggregateMetricLabels(previous), selectAggregateMetricLabels(next))) aggregateInvalidations++
      previous = next
    }
    expect(oldInvalidations).toBe(360)
    expect(accountInvalidations).toBe(1)
    expect(aggregateInvalidations).toBe(2)
  })

  it('updates both fields when an account disappears or changes independently', () => {
    const before = sample(0)
    const next = sample(1)
    delete next.perAccount.a
    expect(shallow(selectAccountMetricLabels(before, 'a'), selectAccountMetricLabels(next, 'a'))).toBe(false)
    expect(shallow(selectAccountMetricLabels(before, 'b'), selectAccountMetricLabels(next, 'b'))).toBe(true)
  })
})
