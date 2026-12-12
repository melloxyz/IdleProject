import {test} from 'node:test'
import assert from 'node:assert/strict'
import {summarizeIdleShell,compareIdleShellRuns} from './idle-shell-evidence.mjs'
const sample=(i=0)=>({elapsedMs:(i+1)*1000,processCount:5,cpu:0.2,workingSetMiB:320+i,privateMiB:145+i,processPeakSumMiB:400+i})
const report=()=>({schemaVersion:1,suite:'idle-shell-proxy',version:'0.4.34',electronVersion:'45.6.0',sessionCount:0,elapsedMs:20050,samples:Array.from({length:20},(_,i)=>sample(i))})
test('idle shell evidence requires complete ordered samples and distinguishes unavailable private memory from zero',()=>{
 const r=report(),s=summarizeIdleShell(r)
 assert.equal(s.sampleCount,20);assert.equal(s.workingSetMedianMiB,329.5);assert.equal(s.privateMedianMiB,154.5);assert.equal(s.workingSetPeakMiB,339)
 assert.equal(summarizeIdleShell({...r,samples:r.samples.map(x=>({...x,privateMiB:null}))}).privateMedianMiB,null)
 for(const patch of [{sessionCount:1},{elapsedMs:19999},{samples:r.samples.slice(1)},{samples:r.samples.map(x=>({...x,privateMiB:-1}))},{samples:r.samples.map((x,i)=>({...x,elapsedMs:i}))}])assert.throws(()=>summarizeIdleShell({...r,...patch}))
})
test('comparison requires complete ABBA and identical versions/engine',()=>{
 const runs=['baseline','candidate','candidate','baseline'].map((side,i)=>({side,index:i+1,readyMs:500+i,storageBytes:1000+i,shutdownMs:100,report:report()}))
 const comparison=compareIdleShellRuns(runs);assert.equal(comparison.baseline.readyMedianMs,501.5);assert.equal(comparison.candidate.readyMedianMs,501.5)
 assert.throws(()=>compareIdleShellRuns(runs.slice(1)))
 assert.throws(()=>compareIdleShellRuns(runs.map((r,i)=>i===2?{...r,side:'baseline'}:r)))
 assert.throws(()=>compareIdleShellRuns(runs.map((r,i)=>i===2?{...r,report:{...r.report,electronVersion:'44.0.0'}}:r)))
})
