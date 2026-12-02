import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
const require=createRequire(import.meta.url)
const profile=await mkdtemp(join(tmpdir(),'idle-perf-'))
try {
  const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_VERIFY_PERFORMANCE:'1'}
  delete env.PORTABLE_EXECUTABLE_DIR
  delete env.ELECTRON_RUN_AS_NODE
  const child=spawn(require('electron'),[resolve('.'),'--verify-isolation'],{env,stdio:'inherit'})
  const timeout=setTimeout(()=>child.kill(),120000)
  try {
    const code=await new Promise((ok,fail)=>{child.once('error',fail);child.once('exit',ok)})
    if(code!==0)throw new Error('Benchmark exit '+code)
    const result=await readFile(join(profile,'performance-result.json'),'utf8')
    if(process.argv[2])await writeFile(process.argv[2],result)
    console.log(result)
  }finally{clearTimeout(timeout)}
}finally{await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
