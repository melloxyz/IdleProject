// Exact same-version Portable A/B benchmark; no application build or profile changes.
import {spawn,execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {mkdtemp,mkdir,copyFile,readFile,realpath,lstat,writeFile,rm} from 'node:fs/promises'
import {tmpdir,freemem,totalmem,cpus,release} from 'node:os'
import {join,resolve,basename} from 'node:path'
import {verifyReleaseArtifact} from './release-trust.mjs'
import {captureVerification,readPortableVerificationOutput,privacyFailureReason} from './privacy-output.mjs'
import {validateBaseline} from './performance-baseline-gate.mjs'
import {comparePortablePerformance} from './portable-performance-comparison.mjs'
const [baselinePath,tag,commit,checksum,candidatePath,candidateHash,destination,...extra]=process.argv.slice(2)
if(process.platform!=='win32'||process.arch!=='x64'||!destination||!candidatePath||!checksum||!baselinePath||!tag||!commit||extra.length||typeof candidateHash!=='string'||candidateHash.length!==64||!/^[a-f0-9]{64}$/.test(candidateHash))throw Error('Expected baseline artifact/tag/commit/manifest, candidate artifact/hash and fresh result path')
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
const name='IdleProject-'+version+'-portable-x64.exe'
if(tag!=='v'+version||basename(candidatePath)!==name||basename(baselinePath)!==name)throw Error('Expected same-version exact Portable builds')
const baseline=await verifyReleaseArtifact({artifact:resolve(baselinePath),checksum:resolve(checksum),tag,sha:commit})
async function digest(file){
  const stat=await lstat(file)
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size<1)throw Error('Expected regular artifact')
  const hash=createHash('sha256')
  for await(const chunk of createReadStream(file))hash.update(chunk)
  return hash.digest('hex')
}
if(await digest(candidatePath)!==candidateHash||baseline.sha256===candidateHash)throw Error('Candidate hash mismatch or identical binaries')
const mib=n=>Math.round(n/1048576)
const report={schemaVersion:1,suite:'portable-short-performance-comparison',version,baseline:{commit,sha256:baseline.sha256},candidate:{commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),sha256:candidateHash,localOnly:true},environment:{platform:process.platform,arch:process.arch,os:release(),cpu:cpus()[0]?.model,logicalCpus:cpus().length,totalRamMiB:mib(totalmem()),node:process.version,startedUtc:new Date().toISOString()},runs:[]}
async function run(side,index){
  const availableBeforeMiB=mib(freemem())
  if(availableBeforeMiB<4096)throw Error('Insufficient free memory for eight-session benchmark; not an application requirement')
  const hash=side==='baseline'?baseline.sha256:candidateHash,source=side==='baseline'?baselinePath:candidatePath
  const root=await mkdtemp(join(await realpath(tmpdir()),'ip-iso-')),profile=join(root,'IdleProject-data')
  try{
    await mkdir(profile)
    const exe=join(root,name)
    await copyFile(source,exe)
    if(await digest(exe)!==hash)throw Error('Portable copy digest mismatch')
    const env={...process.env}
    for(const key of Object.keys(env))if(/^idleproject_|^electron_run_as_node$|^portable_executable_dir$/i.test(key))delete env[key]
    Object.assign(env,{IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PERFORMANCE:'1'})
    const start=Date.now()
    const child=spawn(exe,['--verify-isolation'],{env,cwd:root,stdio:['ignore','pipe','pipe'],windowsHide:true})
    const captured=captureVerification(child)
    let timedOut=false,minAvailableMiB=availableBeforeMiB
    const memory=setInterval(()=>{minAvailableMiB=Math.min(minAvailableMiB,mib(freemem()))},500)
    const timer=setTimeout(()=>{timedOut=true;try{execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',timeout:15000,windowsHide:true})}catch{child.kill()}},120000)
    try{
      const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',ok)})
      const streams=[...captured(),...await readPortableVerificationOutput(root)]
      if(timedOut||code!==0)throw Error('Portable performance '+side+' failed: '+privacyFailureReason(streams))
      const read=async file=>{
        const path=join(profile,file),stat=await lstat(path)
        if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw Error('Invalid benchmark evidence')
        return JSON.parse(await readFile(path,'utf8'))
      }
      const rows=await read('performance-result.json'),shutdown=await read('isolation-result.json')
      validateBaseline(rows)
      if(shutdown.ok!==true||shutdown.shutdown!==true||shutdown.portable!==true||shutdown.version!==version||await digest(exe)!==hash||await digest(source)!==hash)throw Error('Portable benchmark identity or shutdown invalid')
      const evidence={side,index,sha256:hash,availableBeforeMiB,minAvailableMiB,availableAfterMiB:mib(freemem()),durationMs:Date.now()-start,rows}
      console.log(JSON.stringify({run:index,side,status:'pass',memoryMiB:rows.map(r=>Math.round(r.workingSetMiB)),cpu:rows.map(r=>r.cpu),minAvailableMiB}))
      return evidence
    }finally{clearTimeout(timer);clearInterval(memory)}
  }finally{await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
}
for(const [i,side] of ['baseline','candidate','candidate','baseline'].entries())report.runs.push(await run(side,i+1))
report.comparison=comparePortablePerformance(report.runs)
report.environment.finishedUtc=new Date().toISOString()
await writeFile(resolve(destination),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify(report.comparison))
