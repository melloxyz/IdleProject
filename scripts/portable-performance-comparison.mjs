import {validateBaseline} from './performance-baseline-gate.mjs'

// Diagnostic review thresholds, not minimum system requirements or a release approval.
export const reviewBudget=Object.freeze({memoryDeltaPct:10,cpuDeltaPoints:0.5})
export function comparePortablePerformance(runs){
  if(!Array.isArray(runs)||runs.length!==4)throw Error('Expected four matched ABBA runs')
  for(const [i,run] of runs.entries()){
    if(run?.side!==['baseline','candidate','candidate','baseline'][i]||typeof run.sha256!=='string'||run.sha256.length!==64||!/^[a-f0-9]{64}$/.test(run.sha256))throw Error('Invalid performance run identity')
    validateBaseline(run.rows)
    if(run.rows.some(r=>r.workingSetMiB<=0))throw Error('Expected positive working set measurements')
  }
  if(runs[0].sha256!==runs[3].sha256||runs[1].sha256!==runs[2].sha256||runs[0].sha256===runs[1].sha256)throw Error('Inconsistent binary identity')
  const avg=(side,index,field)=>{
    const values=runs.filter(r=>r.side===side).map(r=>r.rows[index][field])
    return values[0]/2+values[1]/2
  }
  const rows=[1,2,4,8].map((count,i)=>{
    const baselineMiB=avg('baseline',i,'workingSetMiB'),candidateMiB=avg('candidate',i,'workingSetMiB')
    const baselineCpu=avg('baseline',i,'cpu'),candidateCpu=avg('candidate',i,'cpu')
    const memoryDeltaPct=(candidateMiB-baselineMiB)/baselineMiB*100,cpuDeltaPoints=candidateCpu-baselineCpu
    return {count,baselineMiB,candidateMiB,memoryDeltaPct,baselineCpu,candidateCpu,cpuDeltaPoints,
      baselineGpuMiB:avg('baseline',i,'gpuProcessWorkingSetMiB'),candidateGpuMiB:avg('candidate',i,'gpuProcessWorkingSetMiB'),
      withinBudget:memoryDeltaPct<=reviewBudget.memoryDeltaPct&&cpuDeltaPoints<=reviewBudget.cpuDeltaPoints}
  })
  return {schemaVersion:1,method:'ABBA mean of per-run short benchmark medians',reviewBudget,withinBudget:rows.every(r=>r.withinBudget),rows}
}
