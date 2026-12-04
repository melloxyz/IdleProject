import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeCompanion } from './companion-sustained-gate.mjs'
function report(){
  return {schemaVersion:1,sessionCount:4,phases:['closed','default-5000','fast-1000'].map((name,i)=>({
    name,elapsedMs:126000,minTicks:1200,samples:Array.from({length:125},()=>({cpu:1,workingSetMiB:500,ipcMs:1})),
    reads:i?Array.from({length:i===1?24:120},(_,j)=>({at:j*(i===1?5000:1000),durationMs:10,inventory:j%(i===1?3:15)===0,market:j===1})):[],
    inventoryOpens:i?8:0,marketOpens:i?1:0,historyOpens:i?1:0
  }))}
}
test('accepts bounded measured Companion workload',()=>assert.equal(summarizeCompanion(report()).length,3))
test('rejects closed polling, short samples, excessive scans or missing fast cadence',()=>{
  for(const mutate of [r=>r.phases[0].reads.push({at:0,durationMs:1,inventory:false,market:false}),r=>r.phases[1].samples.pop(),r=>r.phases[2].marketOpens=9,r=>r.phases[2].reads=r.phases[1].reads]){
    const r=report();mutate(r);assert.throws(()=>summarizeCompanion(r))
  }
})
