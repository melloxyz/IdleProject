import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const counts = [1, 2, 4, 8]

export function validateBaseline(rows) {
  if (!Array.isArray(rows) || rows.length !== counts.length || rows.some((row, index) => row?.count !== counts[index])) {
    throw new Error('Unexpected benchmark session counts')
  }
  for (const row of rows) {
    const fail = field => { throw new Error(`Invalid or excessive ${field} at ${row.count} sessions`) }
    for (const field of ['cpu', 'workingSetMiB', 'gpuProcessCpu', 'gpuProcessWorkingSetMiB']) {
      if (!Number.isFinite(row[field]) || row[field] < 0) fail(field)
    }
    for (const [field, minimum] of [['minTicks', 20], ['hiddenTicks', 5]]) {
      if (!Number.isSafeInteger(row[field]) || row[field] < minimum) fail(field)
    }
    // Includes initial layout and hide phase; at most one bounds application
    // per view. All other tracked native calls were zero in the verified baseline.
    for (const [field, maximum] of Object.entries({ visible: 0, bounds: row.count, attach: 0, mute: 0, zoom: 0 })) {
      const value = row.nativeCalls?.[field]
      if (!Number.isSafeInteger(value) || value < 0 || value > maximum) fail(field)
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('Expected benchmark JSON path')
  const rows = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  validateBaseline(rows)
  console.log('Core performance contract verified: 1/2/4/8 sessions, timer continuity and native operation budgets')
}
