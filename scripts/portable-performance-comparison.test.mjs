import {test} from 'node:test'
import assert from 'node:assert/strict'
import {comparePortablePerformance} from './portable-performance-comparison.mjs'
const rows=()=>[1,2,4,8].map(count=>({count,cpu:0.2,workingSetMiB:600+count*200,gpuProcessCpu:0.02,gpuProcessWorkingSetMiB:100,minTicks:40,hiddenTicks:12,nativeCalls:{visible:0,bounds:count,attach:0,mute:0,zoom:0}}))
const a={side:'baseline',sha256:'a'.repeat(64),rows:rows()},b={side:'candidate',sha256:'b'.repeat(64),rows:rows()}
const runs=()=>[a,b,b,a].map(r=>structuredClone(r))
test('requires matched ABBA runs and distinct binary hashes',()=>{
 const result=comparePortablePerformance(runs())
 assert.equal(result.rows.length,4)
 assert.equal(result.rows[3].memoryDeltaPct,0)
 assert.equal(result.rows[3].cpuDeltaPoints,0)
 for(const bad of [[a,b], [a,a,b,b],[a,b,{...b,sha256:'c'.repeat(64)},a],[a,{...b,sha256:a.sha256},{...b,sha256:a.sha256},a]])assert.throws(()=>comparePortablePerformance(bad))
})
test('detects regression separately from valid benchmark execution',()=>{
 const r=runs();for(const run of r.filter(x=>x.side==='candidate')){run.rows[2].workingSetMiB*=1.25;run.rows[3].cpu+=1}
 const result=comparePortablePerformance(r)
 assert.equal(result.rows[2].memoryDeltaPct,25)
 assert.equal(result.rows[3].cpuDeltaPoints,1)
 assert.equal(result.rows[2].withinBudget,false)
 assert.equal(result.rows[3].withinBudget,false)
 assert.equal(result.withinBudget,false)
})
test('rejects invalid benchmark results and missing evidence',()=>{
 const r=runs();r[1].rows[0].minTicks=1
 assert.throws(()=>comparePortablePerformance(r))
})
