const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0
const median=values=>{const s=[...values].sort((a,b)=>a-b);return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2}
export function summarizeIdleShell(r){
 if(r?.schemaVersion!==1||r.suite!=='idle-shell-proxy'||typeof r.version!=='string'||typeof r.electronVersion!=='string'||r.sessionCount!==0||!finite(r.elapsedMs)||r.elapsedMs<20000||!Array.isArray(r.samples)||r.samples.length!==20)throw Error('Invalid idle shell report')
 let previous=0
 for(const s of r.samples){
  if(!finite(s.elapsedMs)||s.elapsedMs-previous<1000||s.elapsedMs>r.elapsedMs||!Number.isSafeInteger(s.processCount)||s.processCount<1||!finite(s.cpu)||!finite(s.workingSetMiB)||!finite(s.processPeakSumMiB)||s.processPeakSumMiB<s.workingSetMiB||!(s.privateMiB===null||finite(s.privateMiB)))throw Error('Invalid idle shell sample')
  previous=s.elapsedMs
 }
 const samples=r.samples,privateValues=samples.map(s=>s.privateMiB)
 return {sampleCount:samples.length,cpuMedian:median(samples.map(s=>s.cpu)),workingSetMedianMiB:median(samples.map(s=>s.workingSetMiB)),workingSetPeakMiB:Math.max(...samples.map(s=>s.workingSetMiB)),privateMedianMiB:privateValues.every(finite)?median(privateValues):null,processPeakSumMaxMiB:Math.max(...samples.map(s=>s.processPeakSumMiB)),processCountMedian:median(samples.map(s=>s.processCount))}
}
export function compareIdleShellRuns(runs){
 const order=['baseline','candidate','candidate','baseline']
 if(!Array.isArray(runs)||runs.length!==order.length)throw Error('Expected complete ABBA idle shell comparison')
 const rows=runs.map((r,i)=>{
  if(r.side!==order[i]||r.index!==i+1||!finite(r.readyMs)||!finite(r.storageBytes)||!finite(r.shutdownMs)||r.report?.version!==runs[0].report?.version||r.report?.electronVersion!==runs[0].report?.electronVersion)throw Error('Idle shell comparison identity mismatch')
  return {...summarizeIdleShell(r.report),side:r.side,readyMs:r.readyMs,storageBytes:r.storageBytes,shutdownMs:r.shutdownMs}
 })
 const summary=side=>{
  const group=rows.filter(r=>r.side===side),result={readyMedianMs:median(group.map(r=>r.readyMs)),storageMedianBytes:median(group.map(r=>r.storageBytes)),shutdownMedianMs:median(group.map(r=>r.shutdownMs))}
  for(const field of ['cpuMedian','workingSetMedianMiB','workingSetPeakMiB','privateMedianMiB','processPeakSumMaxMiB','processCountMedian'])result[field]=group.every(r=>finite(r[field]))?median(group.map(r=>r[field])):null
  return result
 }
 return {baseline:summary('baseline'),candidate:summary('candidate'),method:'Median of two per-run summaries, ABBA; descriptive only'}
}
