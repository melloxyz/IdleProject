import { readFileSync, appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SUSTAINED_SAMPLE_COUNT as sampleCount, MAX_SUSTAINED_ATTEMPTS, MAX_TRANSITION_GAP_MS, MAX_PROOF_ROWS } from './performance-sustained-transition.mjs'

const median = values => {
  const sorted = [...values].sort((a,b) => a-b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid-1] + sorted[mid]) / 2
}
const p95 = values => [...values].sort((a,b) => a-b)[Math.ceil(values.length * 0.95) - 1]
const metric=value=>Number.isFinite(value)&&value>=0
const integer=value=>Number.isSafeInteger(value)&&value>0
const keys=(object,expected)=>object!==null&&typeof object==='object'&&!Array.isArray(object)&&
  Object.keys(object).length===expected.length&&expected.every(k=>Object.hasOwn(object,k))
const gpu=r=>r.type==='GPU'&&r.bucket==='gpu'
const sameClass=(a,b)=>a?.type===b.type&&a?.bucket===b.bucket
const processTypes=['Browser','Tab','Utility','Zygote','Sandbox helper','GPU','Pepper Plugin','Pepper Plugin Broker','Unknown']
const buckets=['main','shell','utility','gpu','account','shared','unattributed']
const attemptFields=['attempt','sequence','monotonicDeltaMs','cpu','workingSetMiB','ipcMs','delayMs']

// Independently validate the anonymous evidence emitted by the live fixture.
// Tokens are local to a single three-observation proof, not OS identities.
function verifyProofSnapshot(snapshot,tick,complete,fail) {
  if(!keys(snapshot,['sequence','monotonicDeltaMs','state','gap','truncated','coverage','detailCounts','rows'])||
    snapshot.sequence!==tick.sequence||snapshot.monotonicDeltaMs!==tick.monotonicDeltaMs||
    snapshot.monotonicDeltaMs>MAX_TRANSITION_GAP_MS||snapshot.gap!==false||snapshot.truncated!==false||
    snapshot.state!==(complete?'measured':'incomplete'))fail('transition snapshot')
  const c=snapshot.coverage,d=snapshot.detailCounts,rows=snapshot.rows
  if(!keys(c,['complete','processComplete','cpuComplete','accountComplete','validProcesses','rejectedRows','duplicateRows','runningAccounts','attributedAccounts'])||
    c.complete!==complete||c.cpuComplete!==complete||c.processComplete!==true||c.accountComplete!==true||
    c.runningAccounts!==4||c.attributedAccounts!==4||c.rejectedRows!==0||c.duplicateRows!==0)fail('transition coverage')
  if(!keys(d,['processes','accounts','tabs'])||!Array.isArray(rows)||!integer(rows.length)||rows.length>MAX_PROOF_ROWS||
    rows.length!==d.processes||rows.length!==c.validProcesses||d.accounts!==4||d.tabs!==1)fail('transition details')
  const map=new Map()
  for(const r of rows) {
    if(!keys(r,['token','type','bucket','cpuAvailable','ramAvailable'])||!integer(r.token)||r.token>MAX_PROOF_ROWS||
      !processTypes.includes(r.type)||!buckets.includes(r.bucket)||typeof r.cpuAvailable!=='boolean'||
      r.ramAvailable!==true||map.has(r.token))fail('transition process row')
    map.set(r.token,r)
  }
  if(rows.filter(r=>!r.cpuAvailable).length!==(complete?0:1))fail('transition CPU availability')
  return map
}
function verifyTransition(transition,samples,fail) {
  if(!keys(transition,[...attemptFields,'proof'])||transition.cpu!==null||
    !integer(transition.attempt)||transition.attempt<2||transition.attempt>sampleCount||
    !keys(transition.proof,['before','observed','recovery']))fail('transition')
  const predecessor=samples[transition.attempt-2],successor=samples[transition.attempt-1]
  if(predecessor?.attempt!==transition.attempt-1||successor?.attempt!==transition.attempt+1)fail('transition recovery ordering')
  const {before,observed,recovery}=transition.proof
  const prev=verifyProofSnapshot(before,predecessor,true,fail)
  const curr=verifyProofSnapshot(observed,transition,false,fail)
  const next=verifyProofSnapshot(recovery,successor,true,fail)
  const row=[...curr.values()].find(r=>!r.cpuAvailable)
  if(!row||!gpu(row)||prev.has(row.token)||curr.size!==prev.size+1||
    ![...prev].every(([token,r])=>sameClass(curr.get(token),r))||
    ![...prev.values()].some(gpu)||![...curr.values()].some(r=>gpu(r)&&r.cpuAvailable))fail('transition new GPU identity')
  const resolved=next.get(row.token)
  if(!resolved||!gpu(resolved)||!resolved.cpuAvailable||
    ![...next].every(([token,r])=>sameClass(curr.get(token),r))||
    ![...curr].every(([token,r])=>next.has(token)||gpu(r)))fail('transition recovery identity')
  return {attempt:transition.attempt,workingSetMiB:transition.workingSetMiB,ipcMs:transition.ipcMs,
    delayMs:transition.delayMs,recoveryDeltaMs:successor.monotonicDeltaMs}
}
// Independent v3 readiness proof checks; no call into the live classifier.
function verifyReadySnapshot(s,prime,fail){
 if(!keys(s,['sequence','monotonicDeltaMs','state','gap','truncated','coverage','detailCounts','aggregateCpuAvailable','workingSetMiB','rows'])||
  !integer(s.sequence)||(prime?s.monotonicDeltaMs!==null:!metric(s.monotonicDeltaMs)||s.monotonicDeltaMs<=0||s.monotonicDeltaMs>MAX_TRANSITION_GAP_MS)||
  typeof s.gap!=='boolean'||(!prime&&s.gap)||s.truncated!==false||!metric(s.workingSetMiB)||typeof s.aggregateCpuAvailable!=='boolean')fail('readiness snapshot')
 const c=s.coverage,d=s.detailCounts,rows=s.rows
 if(!keys(c,['complete','processComplete','cpuComplete','accountComplete','validProcesses','rejectedRows','duplicateRows','runningAccounts','attributedAccounts'])||
  c.processComplete!==true||c.accountComplete!==true||c.runningAccounts!==4||c.attributedAccounts!==4||c.rejectedRows!==0||c.duplicateRows!==0)fail('readiness coverage')
 if(!keys(d,['processes','accounts','tabs'])||!Array.isArray(rows)||!integer(rows.length)||rows.length>MAX_PROOF_ROWS||
  rows.length!==d.processes||rows.length!==c.validProcesses||d.accounts!==4||d.tabs!==1)fail('readiness details')
 const map=new Map()
 for(const r of rows){
  if(!keys(r,['token','type','bucket','cpuAvailable','ramAvailable'])||!integer(r.token)||r.token>MAX_PROOF_ROWS||
   !processTypes.includes(r.type)||!buckets.includes(r.bucket)||typeof r.cpuAvailable!=='boolean'||r.ramAvailable!==true||map.has(r.token))fail('readiness process')
  map.set(r.token,r)
 }
 const missing=rows.filter(r=>!r.cpuAvailable),complete=missing.length===0
 if(c.complete!==complete||c.cpuComplete!==complete||s.aggregateCpuAvailable!==(missing.length<rows.length))fail('readiness CPU coverage')
 if(s.state==='warmup'){
  if(!prime||missing.length!==rows.length)fail('readiness global warmup')
 }else if(s.state!==(complete?'measured':'incomplete')||s.gap)fail('readiness state')
 return {map,missing,complete}
}
const readinessChecks=r=>r?.visibilityVerified===true&&r?.accountsVerified===true
const aux=r=>(r.type==='GPU'&&r.bucket==='gpu')||(r.type==='Utility'&&r.bucket==='utility')
const subset=(a,b)=>[...a].every(([token,r])=>sameClass(b.get(token),r))
const sameTopology=(a,b)=>a.size===b.size&&subset(a,b)
function verifyReadiness(r,firstSample,fail){
 if(!keys(r,['classification','attemptCount','elapsedMs','prime','observations'])||
  ![1,2].includes(r.attemptCount)||!Array.isArray(r.observations)||r.observations.length!==r.attemptCount||
  !keys(r.prime,['visibilityVerified','accountsVerified','snapshot'])||!readinessChecks(r.prime))fail('readiness contract')
 const prime=verifyReadySnapshot(r.prime.snapshot,true,fail)
 let previousSeq=r.prime.snapshot.sequence,elapsedMs=0
 const observed=[]
 for(const [i,o] of r.observations.entries()){
  if(!keys(o,['attempt','visibilityVerified','accountsVerified','delayMs','checkMs','snapshot'])||
   o.attempt!==i+1||!readinessChecks(o)||!metric(o.delayMs)||!metric(o.checkMs))fail('readiness observation')
  const detail=verifyReadySnapshot(o.snapshot,false,fail)
  if(o.snapshot.sequence!==previousSeq+1)fail('readiness sequence')
  previousSeq=o.snapshot.sequence;elapsedMs+=o.snapshot.monotonicDeltaMs
  observed.push(detail)
 }
 const first=observed[0],last=observed.at(-1)
 if(!last.complete||!metric(r.elapsedMs)||r.elapsedMs!==elapsedMs||elapsedMs>2*MAX_TRANSITION_GAP_MS||
  firstSample?.sequence!==previousSeq+1)fail('readiness timing or first timed sample linkage')
 if(r.attemptCount===1){
  if(r.classification!=='immediate-ready'||!sameTopology(prime.map,first.map))fail('readiness immediate identity')
 }else{
  const row=first.missing[0]
  if(r.classification!=='one-auxiliary-startup-recovered'||first.missing.length!==1||!aux(row)||
   prime.map.has(row.token)||first.map.size!==prime.map.size+1||!subset(prime.map,first.map)||
   !sameTopology(first.map,last.map))fail('readiness auxiliary recovery')
 }
 return {classification:r.classification,attemptCount:r.attemptCount,elapsedMs,
  peakWorkingSetMiB:Math.max(...r.observations.map(o=>o.snapshot.workingSetMiB)),
  maxDelayMs:Math.max(...r.observations.map(o=>o.delayMs)),maxCheckMs:Math.max(...r.observations.map(o=>o.checkMs))}
}
export function summarizeSustained(report) {
  if(report?.schemaVersion!==3||report.sessionCount!==4||!Array.isArray(report.phases)||report.phases.length!==2)throw Error('Invalid sustained report')
  return report.phases.map((phase,i)=>{
    const fail=field=>{throw Error('Invalid sustained '+field+' in phase '+i)}
    if(phase?.name!==['visible','hidden'][i])fail('phase')
    if(!Number.isFinite(phase.elapsedMs)||phase.elapsedMs<120000)fail('elapsedMs')
    if(!Number.isSafeInteger(phase.minTicks)||phase.minTicks<Math.floor(phase.elapsedMs/100*0.6))fail('minTicks')
    if(phase.metricsMessagesSent!==(i===0?sampleCount:0))fail('metricsMessagesSent')
    if(!Array.isArray(phase.samples)||phase.samples.length!==sampleCount)fail('samples')
    const readiness=verifyReadiness(phase.readiness,phase.samples[0],fail)
    if(!Object.hasOwn(phase,'transition')||phase.transition===undefined)fail('transition')
    const hasTransition=phase.transition!==null
    if(phase.attemptCount!==sampleCount+(hasTransition?1:0)||phase.attemptCount>MAX_SUSTAINED_ATTEMPTS)fail('attemptCount')
    for(const sample of phase.samples){
      if(!keys(sample,attemptFields))fail('sample fields')
      if(!metric(sample.cpu))fail('cpu')
    }
    const transition=hasTransition?verifyTransition(phase.transition,phase.samples,fail):null
    const attempts=[...phase.samples]
    if(hasTransition)attempts.splice(phase.transition.attempt-1,0,phase.transition)
    for(const [index,tick] of attempts.entries()){
      if(tick.attempt!==index+1||!integer(tick.sequence)||(index>0&&tick.sequence!==attempts[index-1].sequence+1))fail('attempt ordering/sequence')
      if(!Number.isFinite(tick.monotonicDeltaMs)||tick.monotonicDeltaMs<=0)fail('monotonicDeltaMs')
      for(const field of ['workingSetMiB','ipcMs','delayMs'])if(!metric(tick[field]))fail(field)
    }
    // Prime-to-last sample and timed phase differ slightly at their boundaries.
    // Allow subsecond timer/measurement boundary variation, not a missing tick.
    const observedMs=attempts.reduce((sum,tick)=>sum+tick.monotonicDeltaMs,0)
    if(observedMs+250<phase.attemptCount*1000||observedMs>phase.elapsedMs+250)fail('elapsedMs reconciliation')
    const memory=attempts.map(s=>s.workingSetMiB)
    const first=median(memory.slice(0,12)),last=median(memory.slice(-12))
    return {name:phase.name,elapsedMs:phase.elapsedMs,minTicks:phase.minTicks,
      sampleCount,readiness,attemptCount:phase.attemptCount,transitionCount:hasTransition?1:0,transition,metricsMessagesSent:phase.metricsMessagesSent,
      cpuMedian:median(phase.samples.map(s=>s.cpu)),
      workingSetFirstMiB:first,workingSetLastMiB:last,workingSetDeltaMiB:last-first,workingSetPeakMiB:Math.max(...memory),
      ipcP95Ms:p95(attempts.map(s=>s.ipcMs)),timerDelayP95Ms:p95(attempts.map(s=>s.delayMs))}
  })
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!process.argv[2])throw Error('Expected sustained report path')
  const summary=summarizeSustained(JSON.parse(readFileSync(process.argv[2],'utf8')))
  console.log('SUSTAINED '+JSON.stringify(summary))
  const n=value=>value.toFixed(2)
  const lines=['### Four-session sustained core benchmark',
    'Descriptive hosted measurements; summed working set is not unique RAM. IPC latency includes injected test evaluation. Hidden sampling is instrumentation, not normal app polling. CPU uses only complete samples; RAM and timing include every observed attempt.',
    '| Phase | Valid / attempts | GPU transitions | CPU median % | First RAM MiB | Last RAM MiB | Delta MiB | Peak MiB | IPC p95 ms | Timer delay p95 ms | Min ticks |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...summary.map(s=>'| '+[s.name,s.sampleCount+'/'+s.attemptCount,s.transitionCount,n(s.cpuMedian),n(s.workingSetFirstMiB),n(s.workingSetLastMiB),n(s.workingSetDeltaMiB),n(s.workingSetPeakMiB),n(s.ipcP95Ms),n(s.timerDelayP95Ms),s.minTicks].join(' | ')+' |')]
  for(const s of summary)lines.push(s.name+' readiness: '+s.readiness.classification+'; '+s.readiness.attemptCount+' observations; '+n(s.readiness.elapsedMs)+' ms; peak RAM '+n(s.readiness.peakWorkingSetMiB)+' MiB; max delay '+n(s.readiness.maxDelayMs)+' ms; max account check '+n(s.readiness.maxCheckMs)+' ms (separate from timed samples).')
  for(const s of summary)if(s.transition)lines.push(s.name+' GPU transition at attempt '+s.transition.attempt+
    '; RAM '+n(s.transition.workingSetMiB)+' MiB; IPC '+n(s.transition.ipcMs)+' ms; timer delay '+n(s.transition.delayMs)+
    ' ms; measured recovery after '+n(s.transition.recoveryDeltaMs)+' ms.')
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n')
}
