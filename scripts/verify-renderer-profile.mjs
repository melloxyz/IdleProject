import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const require=createRequire(import.meta.url)
const [variant,target]=process.argv.slice(2)
if(!['before','after'].includes(variant)||!target)throw Error('Expected profile variant and result path')
const profile=await mkdtemp(join(tmpdir(),'idle-renderer-profile-'))
try{
  const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_VERIFY_PERFORMANCE:'1',IDLEPROJECT_VERIFY_RENDERER_PROFILE:'1',IDLEPROJECT_RENDERER_PROFILE_VARIANT:variant}
  delete env.PORTABLE_EXECUTABLE_DIR;delete env.ELECTRON_RUN_AS_NODE
  const child=spawn(require('electron'),[resolve('.'),'--verify-isolation'],{env,stdio:'inherit'})
  const timeout=setTimeout(()=>child.kill(),180000)
  try{
    const code=await new Promise((ok,fail)=>{child.once('error',fail);child.once('exit',ok)})
    if(code!==0)throw Error('Renderer profile exit '+code)
    const raw=await readFile(join(profile,'performance-result.json'),'utf8')
    const report=JSON.parse(raw)
    if(report.variant!==variant)throw Error('Unexpected profile variant')
    await writeFile(target,raw)
  }finally{clearTimeout(timeout)}
}finally{await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
