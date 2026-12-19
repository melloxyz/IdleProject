import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'

const [, , logFile, outputFile] = process.argv
assert(logFile && outputFile, 'Expected native log and output paths')
const marker = 'NATIVE_CAPABILITIES '
const rows = readFileSync(logFile, 'utf8').split(/\r?\n/)
  .filter(line => line.startsWith(marker)).map(line => JSON.parse(line.slice(marker.length)))
const counts = [1, 2, 4, 8]
assert.equal(rows.length, 16, 'Exactly 16 original measured intervals required')
const metric = value => Number.isFinite(value) && value >= 0
for (const [n,row] of rows.entries()) {
  const label = 'sample ' + n + ' (' + row.count + '/' + row.index + ')'
  assert.equal(row.count, counts[Math.floor(n / 4)], label)
  assert.equal(row.index, n % 4, label)
  const c = row.coverage
  const a = row.aggregate
  const p = row.capabilities
  assert(c.processComplete && c.cpuComplete && c.accountComplete && c.complete, label + ' incomplete coverage')
  assert.equal(c.runningAccounts, row.count, label)
  assert.equal(c.attributedAccounts, row.count, label)
  assert.equal(c.rejectedRows, 0, label)
  assert.equal(c.duplicateRows, 0, label)
  assert(Number.isSafeInteger(c.validProcesses) && c.validProcesses > 0, label)
  assert.equal(row.state, 'measured', label)
  assert(metric(a.cpu) && metric(a.memoryBytes), label)
  assert.equal(a.fps, null, label)
  assert.equal(p.systemCpu, 'unavailable', label)
  assert.equal(p.hardwareGpu, 'unavailable', label)
  assert(Number.isSafeInteger(row.privateRows) && row.privateRows >= 0 && row.privateRows <= c.validProcesses, label)
  assert.equal(p.privateMemory, row.privateRows === 0 ? 'unavailable' : row.privateRows === c.validProcesses ? 'measured' : 'partial', label)
  assert(Number.isSafeInteger(row.gpuRows) && row.gpuRows >= 0 && row.gpuRows <= c.validProcesses, label)
  assert.equal(p.gpuProcess, row.gpuRows === 0 ? 'unavailable' : 'measured', label)
  if (row.gpuRows === 0) {
    assert.equal(a.gpuCpu, null, label)
    assert.equal(a.gpuMemoryBytes, null, label)
  } else {
    assert(metric(a.gpuCpu) && metric(a.gpuMemoryBytes), label)
  }
  if (p.systemMemory === 'unavailable') assert.equal(row.systemMemory, null, label)
  else {
    assert.equal(p.systemMemory, 'measured', label)
    const s = row.systemMemory
    assert(s && metric(s.totalBytes) && s.totalBytes > 0 && metric(s.freeBytes) && s.freeBytes <= s.totalBytes, label)
    assert(s.availableBytes === null || metric(s.availableBytes) && s.availableBytes <= s.totalBytes, label)
  }
}
const capabilityStates = Object.fromEntries(Object.keys(rows[0].capabilities).map(key => [
  key, [...new Set(rows.map(row => row.capabilities[key]))]
]))
writeFileSync(outputFile, JSON.stringify({samples:rows.length,capabilityStates,rows},null,2))
console.log('Native capabilities verified: 16/16 complete intervals ' + JSON.stringify(capabilityStates))
