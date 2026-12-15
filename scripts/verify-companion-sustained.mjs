import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { summarizeCompanion } from './companion-sustained-gate.mjs'
const require=createRequire(import.meta.url)
const target=process.argv[2]
if(!target)throw Error('Expected report path')
const profile=await mkdtemp(join(tmpdir(),'idle-companion-sustained-'))
try{
  const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_VERIFY_COMPANION_SUSTAINED:'1'}
  delete env.PORTABLE_EXECUTABLE_DIR;delete env.ELECTRON_RUN_AS_NODE;delete env.IDLEPROJECT_VERIFY_PERFORMANCE
  const child=spawn(require('electron'),[resolve('.'),'--verify-isolation'],{env,stdio:'inherit'})
  let timedOut=false
  const timer=setTimeout(()=>{timedOut=true;child.kill()},900000)
  try{
    const code=await new Promise((ok,fail)=>{child.once('error',fail);child.once('exit',ok)})
    if(timedOut||code!==0)throw Error('Companion verification failed: '+code)
    const raw=await readFile(join(profile,'companion-sustained.json'),'utf8')
    summarizeCompanion(JSON.parse(raw))
    await writeFile(target,raw)
  }finally{clearTimeout(timer)}
}finally{await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
