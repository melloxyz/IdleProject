import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSustainedReadiness,readinessFailureEvidence} from './performance-sustained-readiness.mjs'
import {summarizeSustained} from './performance-sustained-gate.mjs'
const row=(key,type,bucket,cpu=2)=>({key,pid:123456,creationTime:987654,type,bucket,cpu,memoryBytes:1048576})
const base=[row('PRIVATE-Browser','Browser','main'),row('PRIVATE-gpu','GPU','gpu'),row('PRIVATE-utility','Utility','utility'),row('PRIVATE-shell','Tab','shell'),...Array.from({length:4},(_,i)=>row('PRIVATE-account-'+i,'Tab','account'))]
const extra=(type='GPU',bucket='gpu',cpu=null)=>row('PRIVATE-new',type,bucket,cpu)
function payload(sequence,rows=base,{warmup=false,gap=false,change=()=>{}}={}){
 const processes=structuredClone(rows)
 const missing=processes.filter(r=>r.cpu===null)
 const complete=missing.length===0
 const p={sequence,monotonicMs:sequence*1000,aggregate:{cpu:missing.length===processes.length?null:4,memoryBytes:900000000},
  measurement:{state:warmup?'warmup':complete?'measured':'incomplete',gap,truncated:false,
   coverage:{complete,processComplete:true,cpuComplete:complete,accountComplete:true,validProcesses:processes.length,rejectedRows:0,duplicateRows:0,runningAccounts:4,attributedAccounts:4},
   detailCounts:{processes:processes.length,accounts:4,tabs:1},processes}}
 change(p);return p
}
const warmPrime=(gap=false)=>payload(1,base.map(r=>({...r,cpu:null})),{warmup:true,gap})
const checks={visibilityVerified:true,accountsVerified:true}
const tick={...checks,delayMs:2,checkMs:3}
const ready=(prime=warmPrime())=>createSustainedReadiness(prime,checks)
test('warmup or intentional hidden prime gap, measured or partial valid prime; one ready tick',()=>{
 for(const prime of [warmPrime(),warmPrime(true),payload(1),payload(1,[...base.slice(0,-1),{...base.at(-1),cpu:null}])]){
  const t=ready(prime);assert.equal(t.done,false)
  t.observe(payload(2),tick);assert.equal(t.done,true)
  const proof=t.finish()
  assert.equal(proof.classification,'immediate-ready');assert.equal(proof.attemptCount,1);assert.equal(proof.elapsedMs,1000)
  assert.equal(proof.prime.snapshot.monotonicDeltaMs,null)
  assert.equal(proof.observations[0].snapshot.sequence,2)
  assert.throws(()=>t.observe(payload(3),tick),/bound|complete/i)
 }
})
test('one new GPU or Utility recovers on next tick, full identity and privacy proof',()=>{
 for(const [type,bucket] of [['GPU','gpu'],['Utility','utility']]){
  const t=ready()
  t.observe(payload(2,[...base,extra(type,bucket)]),tick)
  assert.equal(t.done,false);assert.throws(()=>t.finish(),/not ready/i)
  t.observe(payload(3,[...base,extra(type,bucket,4)]),tick)
  const proof=t.finish()
  assert.equal(proof.classification,'one-auxiliary-startup-recovered')
  assert.equal(proof.attemptCount,2);assert.equal(proof.elapsedMs,2000)
  const missing=proof.observations[0].snapshot.rows.find(r=>!r.cpuAvailable)
  assert.ok(missing);assert.ok(!proof.prime.snapshot.rows.some(r=>r.token===missing.token))
  assert.ok(proof.observations[1].snapshot.rows.some(r=>r.token===missing.token&&r.cpuAvailable))
  assert.doesNotMatch(JSON.stringify(proof),/PRIVATE|creationTime|"pid"|"key"/)
 }
})
test('prime rejects invalid RAM/account coverage/details/CPU state even before readiness',()=>{
 for(const change of [
  p=>p.measurement.coverage.rejectedRows=1,p=>p.measurement.coverage.duplicateRows=1,p=>p.measurement.truncated=true,
  p=>p.measurement.coverage.accountComplete=false,p=>p.measurement.coverage.attributedAccounts=3,
  p=>p.aggregate.memoryBytes=null,p=>p.measurement.processes[0].memoryBytes=null,
  p=>p.measurement.detailCounts.processes=0,p=>p.measurement.processes[0].key=base[1].key,
  p=>p.measurement.state='unavailable',p=>p.measurement.coverage.cpuComplete=true,
  p=>p.aggregate.cpu=4,p=>p.measurement.processes[0].cpu=2,p=>p.sequence=0
 ]){
  const p=warmPrime();change(p);assert.throws(()=>ready(p),/readiness/i)
 }
 assert.throws(()=>createSustainedReadiness(warmPrime(),{...checks,accountsVerified:false}),/readiness/i)
})
test('rejects all non-auxiliary, multiple/churn, incomplete known CPU, gaps, clock, account and timing observations',()=>{
 const cases=[
  ()=>payload(2,[...base,extra('Tab','account')]),()=>payload(2,[...base,extra('GPU','unattributed')]),
  ()=>payload(2,[...base,extra('Browser','main')]),()=>payload(2,[...base,extra('Unknown','utility')]),
  ()=>payload(2,[...base,extra('Utility','shell')]),()=>payload(2,[...base,extra(),row('other','Utility','utility',null)]),
  ()=>payload(2,base.map((r,i)=>i===1?{...r,cpu:null}:r)),
  ()=>payload(2,[...base.slice(1),extra()]),()=>payload(2,[...base,extra('GPU','gpu',3)]),
  ()=>payload(2,base.slice(1)),()=>payload(2,[...base,extra()],{change:p=>p.measurement.coverage.attributedAccounts=3}),
  ()=>payload(2,[...base,extra()],{change:p=>p.measurement.coverage.rejectedRows=1}),
  ()=>payload(2,[...base,extra()],{change:p=>p.measurement.processes.at(-1).memoryBytes=null}),
  ()=>payload(2,[...base,extra()],{change:p=>p.measurement.truncated=true}),
  ()=>payload(2,[...base,extra()],{change:p=>p.measurement.processes.at(-1).key=base[0].key}),
  ()=>payload(2,[...base,extra()],{change:p=>p.monotonicMs=3501}),
  ()=>payload(3,[...base,extra()]),()=>payload(2,base,{gap:true}),
  ()=>payload(2,base.map(r=>({...r,cpu:null})),{warmup:true}),
  ()=>payload(2,[...base,extra()],{change:p=>p.aggregate.cpu=null})
 ]
 for(const make of cases){
  const t=ready();assert.throws(()=>t.observe(make(),tick),/readiness/i)
  assert.throws(()=>t.observe(payload(2),tick),/failed/i)
 }
 for(const invalid of [{...tick,accountsVerified:false},{...tick,visibilityVerified:false},{...tick,delayMs:-1},{...tick,checkMs:NaN}])
  assert.throws(()=>ready().observe(payload(2),invalid),/readiness/i)
})
test('recovery must be immediate, complete, same topology and key; no third try',()=>{
 const cases=[
  ()=>payload(3),()=>payload(3,[...base,extra()]),()=>payload(3,[...base,extra('GPU','gpu',4),row('other','Utility','utility')]),
  ()=>payload(3,[...base.slice(1),extra('GPU','gpu',4)]),
  ()=>payload(3,[...base,{...extra('GPU','gpu',4),key:'different'}]),
  ()=>payload(3,[...base,extra('Utility','utility',4)]),
  ()=>payload(3,[...base,extra('GPU','gpu',4)],{change:p=>p.monotonicMs=4501}),
  ()=>payload(3,[...base,extra('GPU','gpu',4)],{change:p=>p.measurement.coverage.accountComplete=false})
 ]
 for(const make of cases){
  const t=ready();t.observe(payload(2,[...base,extra()]),tick)
  assert.throws(()=>t.observe(make(),tick),/readiness/i)
  assert.throws(()=>t.observe(payload(3,[...base,extra('GPU','gpu',4)]),tick),/failed/i)
 }
})
test('failure logging contains bounded sanitized snapshot classifications and never raw keys',()=>{
 const prime=warmPrime()
 const p=payload(2,[...base,extra()],{change:p=>{p.measurement.processes.at(-1).type='PRIVATE-untrusted-type';p.measurement.processes[0].bucket='PRIVATE-bucket';p.measurement.coverage.duplicateRows=1}})
 const proof=readinessFailureEvidence({phase:'visible',stage:'readiness',attempt:1,prime,previous:prime,current:p})
 assert.equal(proof.current.coverage.duplicateRows,1)
 assert.equal(proof.current.rows.at(-1).type,'unrecognized')
 assert.equal(proof.current.rows[0].bucket,'unrecognized')
 assert.equal(proof.current.rows.at(-1).cpuAvailable,false)
 assert.doesNotMatch(JSON.stringify(proof),/PRIVATE|creationTime|"pid"|"key"/)
 assert.doesNotThrow(()=>readinessFailureEvidence({phase:'hidden',stage:'timed',attempt:1,prime,previous:prime,current:null}))
})
function reportFromProof(proof){
 const last=proof.observations.at(-1).snapshot.sequence
 return {schemaVersion:3,sessionCount:4,phases:['visible','hidden'].map(name=>({
  name,readiness:structuredClone(proof),elapsedMs:120500,minTicks:1200,metricsMessagesSent:name==='visible'?120:0,attemptCount:120,transition:null,
  samples:Array.from({length:120},(_,i)=>({attempt:i+1,sequence:last+i+1,monotonicDeltaMs:1000,cpu:1,workingSetMiB:700,ipcMs:2,delayMs:1}))
 }))}
}
test('actual tracker proof independently validates 240 timed samples without mixing readiness',()=>{
 const t=ready();t.observe(payload(2,[...base,extra()]),{...tick,delayMs:55,checkMs:80})
 t.observe(payload(3,[...base,extra('GPU','gpu',4)]),tick)
 const report=reportFromProof(t.finish()),[visible,hidden]=summarizeSustained(report)
 assert.equal(visible.sampleCount+hidden.sampleCount,240)
 assert.equal(visible.readiness.attemptCount,2);assert.equal(visible.cpuMedian,1);assert.equal(visible.timerDelayP95Ms,1)
 assert.equal(visible.readiness.maxDelayMs,55);assert.equal(visible.readiness.maxCheckMs,80)
})
