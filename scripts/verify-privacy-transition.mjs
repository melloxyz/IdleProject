import { spawn, execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { randomBytes, createHash } from 'node:crypto'

const require=createRequire(import.meta.url)
const baseline=resolve(process.argv[2]??'.')
const candidate=resolve('.')
if(!process.argv[2]||baseline===candidate)throw Error('Expected separate baseline source tree')
const expected='738fbb6b89ee74637959013a343bd0ce4387a5d4'
const git=(root,args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim()
if(git(baseline,['rev-parse','HEAD'])!==expected||git(baseline,['status','--porcelain']))throw Error('Unexpected baseline source')
const version=async root=>JSON.parse(await readFile(join(root,'package.json'),'utf8')).version
const baselineVersion=await version(baseline),candidateVersion=await version(candidate)
if(baselineVersion!=='0.4.32'||!['0.4.32','0.4.33'].includes(candidateVersion))throw Error('Unexpected AS2 source transition versions')
const digest=async root=>createHash('sha256').update(await readFile(join(root,'out','main','index.js'))).digest('hex')
const priorHash=await digest(baseline),candidateHash=await digest(candidate)
if(priorHash===candidateHash)throw Error('Expected distinct builds')
const root=await mkdtemp(join(tmpdir(),'idleproject-catalog-restart-'))
const profile=join(root,'profile')
const nonce=randomBytes(16).toString('hex')
try{
  await mkdir(profile)
  const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_CATALOG_RESTART_NONCE:nonce}
  for(const key of Object.keys(env))if(['electron_run_as_node','portable_executable_dir','idleproject_verify_performance','idleproject_upgrade_nonce','idleproject_privacy_restart_nonce'].includes(key.toLowerCase()))delete env[key]
  for(const [phase,source,expectedVersion] of [['seed',baseline,baselineVersion],['check',candidate,candidateVersion]]){
    await writeFile(join(root,'restart-fixture.json'),JSON.stringify({nonce,portable:false,version:expectedVersion}),{flag:phase==='seed'?'wx':'w'})
    await rm(join(profile,'isolation-result.json'),{force:true})
    await rm(join(profile,'catalog-restart-result.json'),{force:true})
    const child=spawn(require('electron'),[source,'--verify-isolation','--verify-catalog-restart-'+phase],{env,cwd:source,stdio:['ignore','pipe','pipe'],windowsHide:true})
    let out='',overflow=false,timedOut=false
    for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{if(out.length+b.length>2*1024*1024){overflow=true;child.kill()}else out+=b.toString()})
    const timer=setTimeout(()=>{timedOut=true;child.kill()},60000)
    try{
      const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',ok)})
      if(code!==0||timedOut||overflow||out.includes(nonce))throw Error('Transition '+phase+' failed')
      const result=JSON.parse(await readFile(join(profile,'catalog-restart-result.json'),'utf8'))
      const shutdown=JSON.parse(await readFile(join(profile,'isolation-result.json'),'utf8'))
      if(!result.ok||result.nonce!==nonce||result.phase!==phase||result.accounts!==3||result.version!==expectedVersion||!shutdown.ok||!shutdown.shutdown||shutdown.portable||shutdown.version!==expectedVersion)throw Error('Transition evidence mismatch')
      console.log('AS2 source transition '+phase+' PASS')
    }finally{clearTimeout(timer)}
  }
  if(await digest(baseline)!==priorHash||await digest(candidate)!==candidateHash)throw Error('Build bytes changed during transition')
  console.log(JSON.stringify({suite:'account-privacy-source-transition',ok:true,baseline:expected,baselineBuildSha256:priorHash,candidateBuildSha256:candidateHash,baselineVersion,candidateVersion,accounts:3}))
}finally{await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
