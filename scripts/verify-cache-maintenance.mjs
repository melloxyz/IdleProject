import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'

const require=createRequire(import.meta.url)
const root=await mkdtemp(join(tmpdir(),'idleproject-cache-verify-'))
const profile=join(root,'profile')
await mkdir(profile)
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
const nonce=randomBytes(16).toString('hex')
await writeFile(join(root,'cache-fixture.json'),JSON.stringify({nonce,version}),{flag:'wx'})
const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_CACHE_VERIFY_NONCE:nonce}
delete env.ELECTRON_RUN_AS_NODE
delete env.PORTABLE_EXECUTABLE_DIR
delete env.IDLEPROJECT_VERIFY_PERFORMANCE
console.log('Disposable PF3 fixture: '+root)
for(const phase of ['seed','check']){
  const child=spawn(require('electron'),[resolve('.'),'--verify-isolation','--verify-cache-maintenance-'+phase],{env,stdio:'inherit',windowsHide:true})
  let timedOut=false
  const timeout=setTimeout(()=>{timedOut=true;child.kill()},120_000)
  try{
    const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('exit',ok)})
    if(timedOut||code!==0)throw Error('PF3 '+phase+' '+(timedOut?'timeout':'exit '+code))
    const result=JSON.parse(await readFile(join(profile,phase==='seed'?'cache-seed.json':'cache-restart.json'),'utf8'))
    const shutdown=JSON.parse(await readFile(join(profile,'isolation-result.json'),'utf8'))
    if(result.nonce!==nonce||!shutdown.shutdown||shutdown.portable||shutdown.version!==version||phase==='check'&&(!result.ok||result.assetHits!==0||result.version!==version))throw Error('PF3 result identity mismatch')
    await rename(join(profile,'isolation-result.json'),join(profile,'isolation-result-'+phase+'.json'))
    console.log('PF3 '+phase+' verified '+JSON.stringify(phase==='seed'?result.evidence:{assetHits:result.assetHits}))
  }finally{clearTimeout(timeout)}
}
console.log('PF3 targeted native and full process restart verified; synthetic profile retained for evidence.')
