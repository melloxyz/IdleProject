import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
const require=createRequire(import.meta.url)
const target=process.argv[2]
if(!target)throw Error('Expected PF2 route result path')
const profile=await mkdtemp(join(tmpdir(),'idle-pf2-route-'))
try{
  const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_VERIFY_PERFORMANCE:'1',IDLEPROJECT_VERIFY_PF2_ROUTE:'1'}
  delete env.PORTABLE_EXECUTABLE_DIR
  delete env.ELECTRON_RUN_AS_NODE
  const child=spawn(require('electron'),[resolve('.'),'--verify-isolation'],{env,stdio:'inherit'})
  let timedOut=false
  const timer=setTimeout(()=>{timedOut=true;child.kill()},env.IDLEPROJECT_VERIFY_PF2_SUSTAINED==='1'?900000:240000)
  try{
    const code=await new Promise((ok,fail)=>{child.once('error',fail);child.once('exit',ok)})
    if(timedOut||code!==0)throw Error('PF2 route verification exit '+code)
    const raw=await readFile(join(profile,'performance-result.json'),'utf8')
    const result=JSON.parse(raw)
    const targeted=process.env.IDLEPROJECT_VERIFY_PF2_TARGET==='0,8'
    const cold=process.env.IDLEPROJECT_VERIFY_PF2_COLD
    if(cold){
      if(result.schemaVersion!==1||result.cold!==cold||result.results?.length!==7||result.results.some(row=>row.samples.length-row.transitionSamples!==8))throw Error('Incomplete PF2 cold probe')
    }else if(result.schemaVersion!==1||result.targeted!==targeted||result.results?.length!==(targeted?(result.candidate?10:8):(result.candidate?25:20)))throw Error('Incomplete PF2 route matrix')
    if(env.IDLEPROJECT_VERIFY_PF2_STARTUP_WINDOW==='1'&&(!result.startup||result.startup.sampleCount!==result.startup.samples.length||result.startup.validRam!==result.startup.sampleCount))throw Error('Missing validated startup window')
    if(env.IDLEPROJECT_VERIFY_PF2_SUSTAINED==='1'&&!cold&&!targeted){
      const sustained=result.results.filter(row=>row.count===4&&row.samples.length>0)
      if(sustained.length!==(result.candidate?3:2)||sustained.some(row=>row.samples.length!==120||row.samples.some(s=>s.cpu===null||s.workingSetMiB===null)))throw Error('Incomplete strict sustained phase')
    }
    await writeFile(target,raw)
    console.log('PF2 route matrix complete: '+result.results.length+' phases')
  }finally{clearTimeout(timer)}
}finally{await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
