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

import { runInNewContext } from 'node:vm'
import { createCompanionControls } from './companion-sustained-controls.mjs'
function controlsFixture({persist=true}={}){
  let polling=true,busy=true,value='1000',saved=1000,events=0,drains=0
  const trace=[]
  const select={get disabled(){return busy},get value(){return value},set value(v){value=v},dispatchEvent(){
    assert.equal(polling,false,'interval changed while polling')
    assert.equal(busy,false,'interval changed while busy')
    events++;trace.push('change:'+value)
    if(persist)saved=Number(value)
  }}
  const button={get textContent(){return polling?'Pause':'Resume'}}
  const panel={getAttribute(){if(!polling&&busy&&++drains===2){busy=false;trace.push('drained')}return String(busy)}}
  const document={querySelector(selector){return selector.includes('=pause')?button:selector.includes('=interval')?select:selector.includes('=companion-panel')?panel:null}}
  const run=async js=>runInNewContext(js,{document,Event:class {}})
  const until=async(fn,label)=>{for(let i=0;i<10;i++)if(await fn())return;throw Error(label)}
  const pcClick=async()=>{polling=!polling;trace.push(polling?'resume':'pause')}
  const liveCommand=async kind=>{assert.equal(kind,'status');return {authorized:true,interval:saved}}
  const controls=createCompanionControls({run,until,pcClick,liveCommand,pauseLabel:'Pause',resumeLabel:'Resume'})
  return {controls,trace,get events(){return events},get polling(){return polling}}
}
test('sustained phase pauses, drains an in-flight read, verifies saved interval and resumes',async()=>{
  const f=controlsFixture()
  await f.controls.configureInterval(5000)
  assert.deepEqual(f.trace,['pause','drained','change:5000','resume'])
  assert.equal(f.events,1)
  assert.equal(f.polling,true)
  await f.controls.configureInterval(1000)
  assert.equal(f.events,2)
  assert.equal(f.polling,true)
})
test('sustained phase never resumes on a DOM-only interval change without persisted confirmation',async()=>{
  const f=controlsFixture({persist:false})
  await assert.rejects(f.controls.configureInterval(5000),/interval saved/)
  assert.equal(f.polling,false)
  assert.equal(f.events,1)
})
