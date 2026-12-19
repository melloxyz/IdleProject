import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeSustained } from './performance-sustained-gate.mjs'

const baseRows=[
  ['Browser','main'],['GPU','gpu'],['Utility','utility'],['Tab','shell'],
  ...Array.from({length:4},()=>['Tab','account'])
].map(([type,bucket],i)=>({token:i+1,type,bucket,cpuAvailable:true,ramAvailable:true}))
function evidence(sequence,rows,complete,monotonicDeltaMs=1000) {
  return {sequence,monotonicDeltaMs,state:complete?'measured':'incomplete',gap:false,truncated:false,
    coverage:{complete,processComplete:true,cpuComplete:complete,accountComplete:true,validProcesses:rows.length,rejectedRows:0,duplicateRows:0,runningAccounts:4,attributedAccounts:4},
    detailCounts:{processes:rows.length,accounts:4,tabs:1},rows:structuredClone(rows)}
}
function report(withTransition=false) {
  return {schemaVersion:2,sessionCount:4,phases:['visible','hidden'].map(name=>{
    const event=withTransition&&name==='visible'
    const samples=Array.from({length:120},(_,i)=>{
      const attempt=i+1+(event&&i>=112?1:0)
      return {attempt,sequence:attempt+1,monotonicDeltaMs:1000,cpu:0.5,workingSetMiB:700+i/10,ipcMs:2,delayMs:1}
    })
    const observed=[...baseRows,{token:9,type:'GPU',bucket:'gpu',cpuAvailable:false,ramAvailable:true}]
    const transition=event?{attempt:113,sequence:114,monotonicDeltaMs:1000,cpu:null,workingSetMiB:1000,ipcMs:100,delayMs:50,
      proof:{before:evidence(113,baseRows,true),observed:evidence(114,observed,false),recovery:evidence(115,observed.map(r=>({...r,cpuAvailable:true})),true)}}:null
    return {name,elapsedMs:event?121500:120500,minTicks:1200,metricsMessagesSent:name==='visible'?120:0,attemptCount:event?121:120,samples,transition}
  })}
}
test('summarizes complete sustained phases identically and separates IPC from memory growth',()=>{
  const [visible,hidden]=summarizeSustained(report())
  assert.equal(visible.name,'visible');assert.equal(hidden.name,'hidden')
  assert.equal(visible.ipcP95Ms,2);assert.equal(visible.cpuMedian,0.5)
  assert.ok(Math.abs(visible.workingSetDeltaMiB-10.8)<0.00001)
  assert.equal(visible.workingSetPeakMiB,711.9)
  assert.equal(visible.attemptCount,120);assert.equal(visible.transitionCount,0)
})
test('includes the transition RAM and timing without treating incomplete CPU as a sample',()=>{
  const [visible,hidden]=summarizeSustained(report(true))
  assert.equal(visible.sampleCount,120);assert.equal(visible.attemptCount,121)
  assert.equal(visible.transitionCount,1);assert.equal(visible.cpuMedian,0.5)
  assert.equal(visible.workingSetPeakMiB,1000)
  assert.deepEqual(visible.transition,{attempt:113,workingSetMiB:1000,ipcMs:100,delayMs:50,recoveryDeltaMs:1000})
  assert.equal(hidden.transitionCount,0)
  const p=report(true)
  for(let i=0;i<6;i++) p.phases[0].samples[i].ipcMs=100
  // With 121 observed attempts, 7 high-latency observations affect p95.
  assert.equal(summarizeSustained(p)[0].ipcP95Ms,100)
})
test('rejects truncated, reordered, wrong schema, non-finite or missing samples',()=>{
  const cases=[
    p=>p.schemaVersion=1,p=>p.phases[0].samples.pop(),p=>p.phases[0].samples[0].cpu=null,
    p=>p.phases.reverse(),p=>p.phases[0].samples[0].cpu=NaN,p=>p.phases[0].samples[0].delayMs=-1,
    p=>p.phases[0].samples.reverse(),p=>p.phases[0].samples[1].sequence++,
    p=>p.phases[0].samples[0].monotonicDeltaMs=0,p=>p.phases[0].attemptCount=119,
    p=>p.phases[0].attemptCount=122,p=>p.phases[0].transition=undefined
  ]
  for(const mutate of cases){const p=report();mutate(p);assert.throws(()=>summarizeSustained(p),/Invalid sustained/)}
})
test('rejects shortened runs, stalled background timers and hidden UI messages',()=>{
  for(const [field,value] of [['elapsedMs',1000],['minTicks',30],['metricsMessagesSent',1]]){
    const invalid=report();invalid.phases[1][field]=value
    assert.throws(()=>summarizeSustained(invalid),new RegExp(field))
  }
})
test('independent gate rejects tampered transition proof or unexplained missing attempts',()=>{
  const cases=[
    t=>t.cpu=0,t=>t.attempt=1,t=>t.attempt=114,t=>t.sequence++,t=>t.monotonicDeltaMs=2501,
    t=>t.proof.observed.coverage.cpuComplete=true,t=>t.proof.observed.coverage.rejectedRows=1,
    t=>t.proof.observed.coverage.accountComplete=false,t=>t.proof.observed.coverage.attributedAccounts=3,
    t=>t.proof.observed.gap=true,t=>t.proof.observed.truncated=true,t=>t.proof.observed.rows[8].type='Tab',
    t=>t.proof.observed.rows[8].bucket='account',t=>t.proof.observed.rows[8].token=2,
    t=>t.proof.observed.rows[0].cpuAvailable=false,t=>t.proof.observed.rows[0].ramAvailable=false,
    t=>t.proof.observed.rows[8].pid=1,t=>t.proof.observed.privateKey='bad',
    t=>t.proof.observed.detailCounts.processes=8,t=>t.proof.before.rows[1].type='Tab',
    t=>t.proof.recovery.rows[8].token=10,t=>t.proof.recovery.rows[8].cpuAvailable=false,
    t=>t.proof.recovery.monotonicDeltaMs=2501,t=>t.proof.recovery.sequence++,
    t=>t.proof.recovery.rows[8].ramAvailable=false,t=>t.proof.recovery.rows[0].token=10,
    t=>t.proof.recovery.rows[0].bucket='utility',t=>t.proof.before.sequence=112
  ]
  for(const mutate of cases){const p=report(true);mutate(p.phases[0].transition);assert.throws(()=>summarizeSustained(p),/Invalid sustained/)}
  for(const mutate of [p=>p.phases[0].transition=null,p=>p.phases[0].attemptCount=120,p=>p.phases[0].samples.pop(),p=>p.phases[0].samples[113].sequence+=1,p=>p.phases[0].elapsedMs=120000]){
    const p=report(true);mutate(p);assert.throws(()=>summarizeSustained(p),/Invalid sustained/)
  }
})
