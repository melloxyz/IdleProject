import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import {captureVerification,verifyPrivacyOutput,verifyPrivacyFixtureReport} from './privacy-output.mjs'
const require=createRequire(import.meta.url)
const temp=await mkdtemp(join(tmpdir(),process.argv.includes('--long-profile')?'idleproject-isolation-':'ip-iso-'))
const profile=join(temp,'profile')
try {
  await mkdir(profile)
  const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile}
  for(const key of Object.keys(env))if(['electron_run_as_node','portable_executable_dir','idleproject_verify_performance','idleproject_upgrade_nonce','idleproject_catalog_restart_nonce'].includes(key.toLowerCase()))delete env[key]
  const child=spawn(require('electron'),[resolve('.'),'--verify-isolation','--verify-account-privacy-fixture'],{env,stdio:['ignore','pipe','pipe'],windowsHide:true})
  const captured=captureVerification(child)
  let timedOut=false
  const timeout=setTimeout(()=>{timedOut=true;child.kill()},60000)
  try{
    const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',ok)})
    const streams=captured()
    await verifyPrivacyOutput(temp,streams)
    if(timedOut||code!==0)throw Error('Focused account privacy fixture failed')
    const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
    verifyPrivacyFixtureReport(streams,{platform:process.platform,arch:process.arch,version})
    process.stdout.write(streams[0]);process.stderr.write(streams[1])
    const result=JSON.parse(await readFile(join(profile,'isolation-result.json'),'utf8'))
    if(!result.ok||!result.shutdown||result.portable||result.version!==version)throw Error('Focused fixture profile or shutdown mismatch')
    console.log('Focused account privacy fixture and shutdown passed')
  }finally{clearTimeout(timeout)}
}finally{await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
