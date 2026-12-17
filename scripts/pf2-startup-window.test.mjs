import {test} from 'node:test'
import assert from 'node:assert/strict'
import {validateStartupWindow} from './pf2-startup-window.mjs'
const proc=(pid,type,creationTime=1000)=>({pid,type,creationTime,cpu:0})
const normal=[proc(1,'Browser'),proc(2,'GPU'),proc(3,'Utility'),proc(4,'Tab')]
const sample=(i,processes=normal,cpu=.1)=>({sequence:i,monotonicMs:i*1000,cpu,workingSetMiB:1000,gap:false,state:cpu===null?'incomplete':'measured',coverage:{cpuComplete:cpu!==null,processComplete:true,accountComplete:true,rejectedRows:0,duplicateRows:0,runningAccounts:4,attributedAccounts:4,validProcesses:processes.length},processes})
const sequence=()=>Array.from({length:31},(_,i)=>sample(i+105))
const transient=()=>sample(121,[...normal,proc(5,'GPU',121000)],null)
test('retains and validates a transient second GPU near Chromium startup collection',()=>{
 const s=sequence();s[16]=transient()
 assert.deepEqual(validateStartupWindow(s),{sampleCount:31,validCpu:30,validRam:31,gpuWarmupSequences:[121]})
})
test('accepts a startup interval with no observed transient',()=>assert.deepEqual(validateStartupWindow(sequence()),{sampleCount:31,validCpu:31,validRam:31,gpuWarmupSequences:[]}))
test('rejects missing coverage, non-GPU change, repeated, late, unrecovered or unrelated incomplete intervals',()=>{
 for(const mutate of [
  s=>{s[16]=transient();s[16].coverage.accountComplete=false},
  s=>{s[16]=sample(121,[...normal,proc(5,'Tab',121000)],null)},
  s=>{s[16]=sample(121,[normal[0],normal[2],normal[3],proc(5,'GPU',121000)],null)},
  s=>{s[16]=transient();s[17]=sample(122,[...normal,proc(6,'GPU',122000)],null)},
  s=>{s[26]=sample(131,[...normal,proc(5,'GPU',131000)],null)},
  s=>{s[16]=transient();s[17]=sample(122,[...normal,proc(5,'GPU',121000)],.1)},
  s=>{s[16]=sample(121,normal,null)},
  s=>{s[16]=transient();s[16].workingSetMiB=null},
  s=>{s[16]=transient();s[16].gap=true},
  s=>{s[16]=transient();s[17].sequence++},
  s=>{s.splice(0,12)},s=>{s.pop()}
 ]){const s=sequence();mutate(s);assert.throws(()=>validateStartupWindow(s))}
})
