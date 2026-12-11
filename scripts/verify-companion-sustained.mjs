import { spawn } from 'node:child_process'
import { readFile, writeFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { summarizeCompanion } from './companion-sustained-gate.mjs'
import {createPrivacyVerificationProfile,captureVerification,verifyPrivacyOutput,verifyPrivacyFixtureReport,privacyFailureReason} from './privacy-output.mjs'
const require=createRequire(import.meta.url)
const target=process.argv[2]
if(!target)throw Error('Expected report path')
const {root,profile}=await createPrivacyVerificationProfile()
try{
  const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_VERIFY_COMPANION_SUSTAINED:'1'}
  delete env.PORTABLE_EXECUTABLE_DIR;delete env.ELECTRON_RUN_AS_NODE;delete env.IDLEPROJECT_VERIFY_PERFORMANCE
  const child=spawn(require('electron'),[resolve('.'),'--verify-isolation'],{env,stdio:['ignore','pipe','pipe'],windowsHide:true})
  const captured=captureVerification(child)
  let timedOut=false
  const timer=setTimeout(()=>{timedOut=true;child.kill()},900000)
  try{
    const code=await new Promise((ok,fail)=>{child.once('error',fail);child.once('close',ok)})
    const streams=captured()
    if(timedOut||code!==0)throw Error('Companion verification failed: '+code+'; '+privacyFailureReason(streams))
    await verifyPrivacyOutput(root,streams)
    const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
    verifyPrivacyFixtureReport(streams,{platform:process.platform,arch:process.arch,version})
    const shutdown=JSON.parse(await readFile(join(profile,'isolation-result.json'),'utf8'))
    if(!shutdown.ok||!shutdown.shutdown||shutdown.portable||shutdown.version!==version)throw Error('Companion shutdown evidence invalid')
    process.stdout.write(streams[0]);process.stderr.write(streams[1])
    const raw=await readFile(join(profile,'companion-sustained.json'),'utf8')
    summarizeCompanion(JSON.parse(raw))
    await writeFile(target,raw)
  }finally{clearTimeout(timer)}
}finally{await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
