import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareProfiles } from './renderer-profile-gate.mjs'
import { instrumentRenderer } from './renderer-profile-instrument.mjs'

function report(variant){
  const before=variant==='before'
  return {schemaVersion:1,variant,sessionCount:4,sampleCount:40,phases:['unchanged-labels','changing-labels'].map((name,i)=>({name,elapsedMs:5000,minTicks:50,counts:{rows:before?160:0,footer:before?40:0,accountLabels:!before&&i?160:0,aggregateLabels:!before&&i?40:0,received:40}}))}
}
test('accepts measured isolation and changed metric rendering',()=>assert.doesNotThrow(()=>compareProfiles(report('before'),report('after'))))
test('rejects missing samples, parent rerenders and suppressed changes',()=>{
  for(const mutate of [r=>r.phases[0].counts.received--,r=>r.phases[0].counts.rows++,r=>r.phases[1].counts.accountLabels=0,r=>r.phases[0].minTicks=0]){
    const r=report('after');mutate(r);assert.throws(()=>compareProfiles(report('before'),r))
  }
})
test('instruments exactly one expected function and fails closed on drift',()=>{
  const source='function AccountRow({ account }: { account: Account }) {\n  return null\n}'
  assert.match(instrumentRenderer(source,'Sidebar.tsx','before'),/__idleProfile\.rows\+\+/)
  assert.throws(()=>instrumentRenderer(source+'\n'+source,'Sidebar.tsx','before'))
  assert.throws(()=>instrumentRenderer(source,'Sidebar.tsx','after'))
})
