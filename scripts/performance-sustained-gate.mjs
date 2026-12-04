import { readFileSync, appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const sampleCount = 120
const median = values => {
  const sorted = [...values].sort((a,b) => a-b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid-1] + sorted[mid]) / 2
}
const p95 = values => [...values].sort((a,b) => a-b)[Math.ceil(values.length * 0.95) - 1]

export function summarizeSustained(report) {
  if (report?.schemaVersion !== 1 || report.sessionCount !== 4 ||
      !Array.isArray(report.phases) || report.phases.length !== 2) throw Error('Invalid sustained report')
  return report.phases.map((phase,i) => {
    const fail = field => { throw Error('Invalid sustained ' + field + ' in phase ' + i) }
    if (phase?.name !== ['visible','hidden'][i]) fail('phase')
    if (!Number.isFinite(phase.elapsedMs) || phase.elapsedMs < 120000) fail('elapsedMs')
    if (!Number.isSafeInteger(phase.minTicks) || phase.minTicks < Math.floor(phase.elapsedMs / 100 * 0.6)) fail('minTicks')
    if (phase.metricsMessagesSent !== (i === 0 ? sampleCount : 0)) fail('metricsMessagesSent')
    if (!Array.isArray(phase.samples) || phase.samples.length !== sampleCount) fail('samples')
    for (const sample of phase.samples) {
      for (const field of ['cpu','workingSetMiB','ipcMs','delayMs']) {
        if (!Number.isFinite(sample?.[field]) || sample[field] < 0) fail(field)
      }
    }
    const memory = phase.samples.map(s => s.workingSetMiB)
    const first = median(memory.slice(0,12)), last = median(memory.slice(-12))
    return { name: phase.name, elapsedMs: phase.elapsedMs, minTicks: phase.minTicks,
      sampleCount, metricsMessagesSent: phase.metricsMessagesSent,
      cpuMedian: median(phase.samples.map(s => s.cpu)),
      workingSetFirstMiB: first, workingSetLastMiB: last,
      workingSetDeltaMiB: last - first, workingSetPeakMiB: Math.max(...memory),
      ipcP95Ms: p95(phase.samples.map(s => s.ipcMs)),
      timerDelayP95Ms: p95(phase.samples.map(s => s.delayMs)) }
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw Error('Expected sustained report path')
  const summary = summarizeSustained(JSON.parse(readFileSync(process.argv[2], 'utf8')))
  console.log('SUSTAINED ' + JSON.stringify(summary))
  const n = value => value.toFixed(2)
  const lines = ['### Four-session sustained core benchmark',
    'Descriptive hosted measurements; summed working set is not unique RAM. IPC latency includes injected test evaluation. Hidden sampling is instrumentation, not normal app polling.',
    '| Phase | Samples | CPU median % | First RAM MiB | Last RAM MiB | Delta MiB | Peak MiB | IPC p95 ms | Timer delay p95 ms | Min ticks |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...summary.map(s => '| ' + [s.name,s.sampleCount,n(s.cpuMedian),n(s.workingSetFirstMiB),n(s.workingSetLastMiB),n(s.workingSetDeltaMiB),n(s.workingSetPeakMiB),n(s.ipcP95Ms),n(s.timerDelayP95Ms),s.minTicks].join(' | ') + ' |')]
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
}
