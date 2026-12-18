import { formatBytes, formatCpu, formatUptime } from './i18n'
import { hasGpuMetrics } from './metricsAggregate'
import type { MetricsPayload } from './types'

const unavailable='N/A'
const formatMetric=(value:number|null|undefined,format:(number:number)=>string):string =>
  typeof value==='number' && Number.isFinite(value) && value>=0 ? format(value) : unavailable

/** Compare rendered labels, not changing sample timestamps or payload identity. */
export function selectAccountMetricLabels(metrics: MetricsPayload | null, accountId: string): readonly [string, string] {
  const live=metrics && Object.hasOwn(metrics.perAccount,accountId)?metrics.perAccount[accountId]:undefined
  return [formatMetric(live?.cpu,formatCpu),formatMetric(live?.memoryBytes,formatBytes)]
}

export function selectAggregateMetricLabels(metrics: MetricsPayload | null): readonly [string, string, string | null, string] {
  const aggregate=metrics?.aggregate
  const coverage=metrics?.measurement?.coverage
  return [
    formatMetric(coverage?.cpuComplete===false?null:aggregate?.cpu,formatCpu),
    formatMetric(coverage?.processComplete===false?null:aggregate?.memoryBytes,formatBytes),
    coverage?.processComplete!==false && metrics?.measurement?.capabilities.gpuProcess!=='partial' && aggregate && hasGpuMetrics(aggregate) ? formatCpu(aggregate.gpuCpu) + ' ' + formatBytes(aggregate.gpuMemoryBytes) : null,
    formatMetric(aggregate?.uptimeMs,formatUptime)
  ]
}

export const RUNNING_START_WARN_AFTER = 6

export function shouldWarnRunningStart(runningCountBeforeStart: number): boolean {
  return runningCountBeforeStart >= RUNNING_START_WARN_AFTER
}
