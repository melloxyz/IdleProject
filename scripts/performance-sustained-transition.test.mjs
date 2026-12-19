import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSustainedPhaseTracker } from './performance-sustained-transition.mjs'

const process = (key,type,bucket,cpu=2) => ({key,pid:123,creationTime:2,type,bucket,cpu,memoryBytes:1048576})
const ordinary = [
  process('PRIVATE-main','Browser','main'),process('PRIVATE-gpu','GPU','gpu'),
  process('PRIVATE-utility','Utility','utility'),process('PRIVATE-shell','Tab','shell'),
  ...Array.from({length:4},(_,i)=>process('PRIVATE-account-'+i,'Tab','account'))
]
const newGpu = process('PRIVATE-new-gpu','GPU','gpu',null)
function payload(seq, rows=ordinary, tweaks=()=>{}) {
  const processes=structuredClone(rows), cpuComplete=processes.every(p=>p.cpu!==null)
  const p={sequence:seq,monotonicMs:seq*1000,aggregate:{cpu:4,memoryBytes:900000000},
    measurement:{gap:false,state:cpuComplete?'measured':'incomplete',truncated:false,
      coverage:{complete:cpuComplete,processComplete:true,cpuComplete,accountComplete:true,validProcesses:processes.length,rejectedRows:0,duplicateRows:0,runningAccounts:4,attributedAccounts:4},
      detailCounts:{processes:processes.length,accounts:4,tabs:1},processes}}
  tweaks(p)
  return p
}
const warm=(seq,tweak)=>payload(seq,[...ordinary,newGpu],tweak)
const recovered=(seq,tweak)=>payload(seq,[...ordinary,{...newGpu,cpu:3}],tweak)
const setup=()=>createSustainedPhaseTracker(payload(1))
const accepted=(tracker,sequence)=>assert.equal(tracker.observe(payload(sequence)).kind,'complete')
const beforeTransition=()=>{const t=setup();accepted(t,2);return t}

test('exactly 120 complete observations with unchanged ordinary path',()=>{
  const t=setup()
  for(let n=2;n<=121;n++) accepted(t,n)
  assert.equal(t.done,true)
  assert.deepEqual(t.finish(),{attemptCount:120,transitionProof:null})
  assert.throws(()=>t.observe(payload(122)),/bound|complete/i)
})
test('new GPU at observed sample 113 recovers on next tick; 121 attempts and no real identity persisted',()=>{
  const t=setup()
  for(let n=2;n<=113;n++) accepted(t,n)
  const transition=t.observe(warm(114))
  assert.equal(transition.kind,'gpu-transition')
  assert.equal(transition.attempt,113)
  assert.equal(transition.monotonicDeltaMs,1000)
  assert.equal(t.observe(recovered(115)).kind,'complete')
  for(let n=116;n<=122;n++) assert.equal(t.observe(recovered(n)).kind,'complete')
  const result=t.finish()
  assert.equal(result.attemptCount,121)
  assert.equal(t.done,true)
  const proof=result.transitionProof
  assert.equal(proof.before.rows.length,8)
  assert.equal(proof.observed.rows.length,9)
  const newRow=proof.observed.rows.find(r=>!r.cpuAvailable)
  assert.ok(newRow)
  assert.ok(!proof.before.rows.some(r=>r.token===newRow.token))
  assert.ok(proof.recovery.rows.some(r=>r.token===newRow.token&&r.cpuAvailable))
  assert.doesNotMatch(JSON.stringify(proof),/PRIVATE|creationTime|"pid"|"key"/)
})
test('transition at final scheduled tick requires tick 121; old GPU may exit after warmup',()=>{
  const t=setup()
  for(let n=2;n<=120;n++) accepted(t,n)
  assert.equal(t.observe(warm(121)).kind,'gpu-transition')
  assert.equal(t.done,false)
  assert.throws(()=>t.finish(),/complete/i)
  assert.equal(t.observe(payload(122,[...ordinary.filter(p=>p.type!=='GPU'),{...newGpu,cpu:4}])).kind,'complete')
  assert.equal(t.finish().attemptCount,121)
})
test('rejects first tick exception and incomplete previous account/coverage',()=>{
  assert.throws(()=>setup().observe(warm(2)),/Incomplete/)
  const t=setup()
  t.observe(payload(2,ordinary,p=>{p.measurement.coverage.accountComplete=false;p.measurement.coverage.complete=false;p.measurement.state='incomplete'}))
  assert.throws(()=>t.observe(warm(3)),/Incomplete/)
})
test('rejects all ambiguous process and coverage cases without broadening normal sample policy',()=>{
  const cases=[
    ['known gpu',()=>payload(3,ordinary.map(p=>p.type==='GPU'?{...p,cpu:null}:p))],
    ['non-gpu',()=>payload(3,[...ordinary,process('other','Utility','utility',null)])],
    ['sole gpu',()=>payload(3,[...ordinary.filter(p=>p.type!=='GPU'),newGpu])],
    ['duplicate key',()=>warm(3,p=>{p.measurement.processes.at(-1).key=ordinary[0].key})],
    ['bucket',()=>warm(3,p=>{p.measurement.processes.at(-1).bucket='unattributed'})],
    ['multiple missing CPU',()=>warm(3,p=>{p.measurement.processes[0].cpu=null})],
    ['invalid CPU',()=>warm(3,p=>{p.measurement.processes[0].cpu=NaN})],
    ['missing RAM',()=>warm(3,p=>{p.measurement.processes[0].memoryBytes=null})],
    ['truncated',()=>warm(3,p=>{p.measurement.truncated=true})],
    ['gap',()=>warm(3,p=>{p.measurement.gap=true})],
    ['warmup state',()=>warm(3,p=>{p.measurement.state='warmup'})],
    ['rejected',()=>warm(3,p=>{p.measurement.coverage.rejectedRows=1})],
    ['duplicates',()=>warm(3,p=>{p.measurement.coverage.duplicateRows=1})],
    ['account coverage',()=>warm(3,p=>{p.measurement.coverage.attributedAccounts=3})],
    ['process coverage',()=>warm(3,p=>{p.measurement.coverage.processComplete=false})],
    ['new plus disappeared',()=>payload(3,[...ordinary.slice(1),newGpu])],
    ['extra new',()=>payload(3,[...ordinary,newGpu,process('other','GPU','gpu')])],
    ['invalid aggregate CPU',()=>warm(3,p=>{p.aggregate.cpu=null})],
    ['wrong detail count',()=>warm(3,p=>{p.measurement.detailCounts.processes++})],
    ['long interval',()=>warm(3,p=>{p.monotonicMs=4501})],
    ['sequence gap',()=>warm(4)]
  ]
  for(const [name,make] of cases) assert.throws(()=>beforeTransition().observe(make()),/Incomplete|sequence|clock/i,name)
})
test('next tick must fully recover same GPU, no second chance; second event in phase fails',()=>{
  const cases=[
    ()=>warm(4),
    ()=>payload(4),
    ()=>recovered(4,p=>{p.measurement.processes.at(-1).key='other'}),
    ()=>recovered(4,p=>{p.measurement.coverage.accountComplete=false}),
    ()=>recovered(4,p=>{p.monotonicMs=5501}),
    ()=>recovered(5),
    ()=>payload(4,[...ordinary.slice(1),{...newGpu,cpu:3}]),
    ()=>payload(4,[...ordinary,{...newGpu,cpu:3},process('other','GPU','gpu')])
  ]
  for(const make of cases){
    const t=beforeTransition()
    t.observe(warm(3))
    assert.throws(()=>t.observe(make()),/recovery|sequence|clock/i)
    assert.throws(()=>t.observe(recovered(4)),/failed/i)
  }
  const t=beforeTransition()
  t.observe(warm(3));t.observe(recovered(4))
  assert.throws(()=>t.observe(payload(5,[...ordinary,{...newGpu,cpu:3},process('next','GPU','gpu',null)])),/Incomplete/)
  const fresh=beforeTransition()
  assert.equal(fresh.observe(warm(3)).kind,'gpu-transition')
})
