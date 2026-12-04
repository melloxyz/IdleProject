import { formatBytes, formatCpu, formatUptime } from './i18n'
import { hasGpuMetrics } from './metricsAggregate'
import type { MetricsPayload } from './types'

/** Compare rendered labels, not changing sample timestamps or payload identity. */
export function selectAccountMetricLabels(metrics: MetricsPayload | null, accountId: string): readonly [string, string] {
  const live = metrics?.perAccount[accountId]
  return [formatCpu(live?.cpu ?? 0), formatBytes(live?.memoryBytes ?? 0)]
}

export function selectAggregateMetricLabels(metrics: MetricsPayload | null): readonly [string, string, string | null, string] {
  const aggregate = metrics?.aggregate
  return [
    formatCpu(aggregate?.cpu ?? 0),
    formatBytes(aggregate?.memoryBytes ?? 0),
    aggregate && hasGpuMetrics(aggregate) ? formatCpu(aggregate.gpuCpu) + ' ' + formatBytes(aggregate.gpuMemoryBytes) : null,
    formatUptime(aggregate?.uptimeMs ?? 0)
  ]
}

export const RUNNING_START_WARN_AFTER = 6

export function shouldWarnRunningStart(runningCountBeforeStart: number): boolean {
  return runningCountBeforeStart >= RUNNING_START_WARN_AFTER
}
