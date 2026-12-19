import assert from 'node:assert/strict'

// Explicit startup-only contract. The steady 120-sample route gate is unchanged.
// Chromium schedules GPU information collection around 120s after startup.
// Preserve all samples, accept only the observed one-interval additive GPU
// lifecycle, and fail on any other incomplete data or lost account coverage.
const keys=rows=>rows.map(r=>r.pid+':'+r.creationTime+':'+r.type).sort()
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0
export function validateStartupWindow(samples){
 assert.ok(samples.length>=21&&samples[0].monotonicMs<=115000&&samples.at(-1).monotonicMs>=135000,'startup observation does not span the expected window')
 const gpuWarmupSequences=[]
 for(const [i,s] of samples.entries()){
  const c=s.coverage
  assert.ok(!s.gap&&c.processComplete&&c.accountComplete&&c.runningAccounts===4&&c.attributedAccounts===4&&c.rejectedRows===0&&c.duplicateRows===0&&valid(s.workingSetMiB)&&c.validProcesses===s.processes.length,'startup coverage')
  const identities=keys(s.processes)
  assert.equal(new Set(identities).size,identities.length,'duplicate process identity')
  if(i){const p=samples[i-1];assert.ok(s.sequence===p.sequence+1&&s.monotonicMs-p.monotonicMs>=800&&s.monotonicMs-p.monotonicMs<=2500,'startup cadence')}
  if(valid(s.cpu)){assert.ok(c.cpuComplete,'startup CPU coverage');continue}
  assert.ok(s.cpu===null&&!c.cpuComplete&&s.state==='incomplete'&&s.monotonicMs>=115000&&s.monotonicMs<=130000&&i>0&&i<samples.length-1&&!gpuWarmupSequences.length,'unexpected incomplete startup interval')
  const prev=samples[i-1],next=samples[i+1]
  assert.ok(valid(prev.cpu)&&prev.coverage.cpuComplete&&valid(next.cpu)&&next.coverage.cpuComplete,'GPU interval did not recover immediately')
  const old=keys(prev.processes)
  const added=s.processes.filter(r=>!old.includes(r.pid+':'+r.creationTime+':'+r.type))
  assert.ok(added.length===1&&added[0].type==='GPU'&&added[0].cpu===0&&prev.processes.some(r=>r.type==='GPU')&&old.every(k=>identities.includes(k))&&identities.length===old.length+1,'not an additive GPU information process')
  assert.deepEqual(keys(next.processes),old,'temporary GPU process did not disappear')
  gpuWarmupSequences.push(s.sequence)
 }
 assert.ok(samples.slice(-5).every(s=>valid(s.cpu)&&s.coverage.cpuComplete),'startup window did not settle')
 return {sampleCount:samples.length,validCpu:samples.length-gpuWarmupSequences.length,validRam:samples.length,gpuWarmupSequences}
}
