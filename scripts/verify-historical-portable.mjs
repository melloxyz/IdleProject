// Historical Portable transition: exact attested releases, disposable profiles only.
// This fixture proves catalog account persistence; it is not a removal/revocation proof.
import {spawn,execFileSync} from 'node:child_process'
import {createHash,randomBytes} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {mkdtemp,mkdir,copyFile,readFile,writeFile,rm,realpath,lstat,cp,rename,truncate} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {verifyReleaseArtifact,stagePortable} from './release-trust.mjs'
import {profileFingerprint} from './profile-fingerprint.mjs'
import {validateTransition,verifyTransitionPhase} from './release-transition.mjs'
import {captureVerification} from './privacy-output.mjs'

const [firstDir,firstTag,firstCommit,secondDir,secondTag,secondCommit,destination,...extra]=process.argv.slice(2)
if(process.platform!=='win32'||!firstDir||!secondDir||!firstTag||!secondTag||!firstCommit||!secondCommit||extra.length)throw Error('Expected two Windows Portable release directories, exact tags and commits')
const identity=async(dir,tag,sha)=>{
  const artifact=resolve(dir,'IdleProject-'+tag.slice(1)+'-portable-x64.exe')
  const verified=await verifyReleaseArtifact({artifact,checksum:resolve(dir,'SHA256SUMS.txt'),tag,sha})
  return {...verified,artifact,checksum:resolve(dir,'SHA256SUMS.txt'),tag,commit:sha}
}
const first=await identity(firstDir,firstTag,firstCommit),second=await identity(secondDir,secondTag,secondCommit)
validateTransition(first,second)
const root=await mkdtemp(join(await realpath(tmpdir()),'idleproject-catalog-restart-'))
const profile=join(root,'IdleProject-data')
const nonce=randomBytes(16).toString('hex')
const digest=async path=>{
  const hash=createHash('sha256')
  for await(const chunk of createReadStream(path))hash.update(chunk)
  return hash.digest('hex')
}
async function phase(name,item){
  const executable=join(root,item.name)
  if(await digest(executable)!==item.sha256)throw Error('Staged Portable hash mismatch')
  await writeFile(join(root,'restart-fixture.json'),JSON.stringify({nonce,portable:true,version:item.version}),{flag:name==='seed'?'wx':'w'})
  for(const file of ['catalog-restart-result.json','isolation-result.json'])await rm(join(profile,file),{force:true})
  const env={...process.env}
  for(const key of Object.keys(env))if(/^idleproject_|^electron_run_as_node$|^portable_executable_dir$/i.test(key))delete env[key]
  Object.assign(env,{IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_CATALOG_RESTART_NONCE:nonce})
  const child=spawn(executable,['--verify-isolation','--verify-catalog-restart-'+name],{env,cwd:root,stdio:['ignore','pipe','pipe'],windowsHide:true})
  const captured=captureVerification(child)
  let timedOut=false
  const timer=setTimeout(()=>{
    timedOut=true
    try{execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',timeout:15000,windowsHide:true})}catch{child.kill()}
  },120000)
  try{
    const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',ok)})
    const forms=[nonce,nonce+'-0',nonce+'-1'].flatMap(v=>[v,Buffer.from(v).toString('base64'),Buffer.from(v).toString('base64url')])
    if(timedOut||code!==0||captured().some(v=>forms.some(f=>v.includes(f))))throw Error('Portable transition '+name+' failed')
    const read=async file=>{
      const path=join(profile,file),stat=await lstat(path)
      if(!stat.isFile()||stat.isSymbolicLink()||stat.size>4096)throw Error('Invalid phase evidence')
      return JSON.parse(await readFile(path,'utf8'))
    }
    verifyTransitionPhase({result:await read('catalog-restart-result.json'),shutdown:await read('isolation-result.json'),nonce,phase:name,version:item.version,portable:true})
    if(await digest(executable)!==item.sha256)throw Error('Portable changed during execution')
    console.log('Historical Portable '+name+' '+item.version+' PASS')
  }finally{clearTimeout(timer)}
}
let report
try{
  await mkdir(profile)
  const old=join(root,first.name),next=join(root,second.name)
  await copyFile(first.artifact,old)
  await phase('seed',first)
  const backup=join(root,'profile-backup'),before=await profileFingerprint(profile)
  await cp(profile,backup,{recursive:true,errorOnExist:true,force:false})
  if(await profileFingerprint(backup)!==before||await profileFingerprint(profile)!==before)throw Error('Profile backup mismatch')
  const stage=item=>({artifact:item.artifact,checksum:item.checksum,tag:item.tag,sha:item.commit,previous:old})
  async function rejectStage(options,label,expected){
    let rejected=false
    try{await stagePortable(options)}catch(error){rejected=expected(error)}
    if(!rejected)throw Error('Expected staging rejection not established: '+label)
    console.log('Historical Portable '+label+' rejected PASS')
  }
  const damaged=join(root,'damaged-download');await mkdir(damaged)
  const partial=join(damaged,second.name)
  await copyFile(second.artifact,partial)
  await truncate(partial,Math.floor((await lstat(partial)).size/2))
  await rejectStage({...stage(second),artifact:partial},'truncated-download',e=>e.message==='Artifact digest mismatch')
  if(await lstat(next).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e}))throw Error('Truncated download left staged executable')
  const staged=await stagePortable(stage(second))
  if(staged.destination!==next||staged.sha256!==second.sha256)throw Error('Staging identity mismatch')
  await rejectStage(stage(second),'existing-destination',e=>e.code==='EEXIST')
  await rejectStage({...stage(first),previous:next},'downgrade',e=>e.message==='Portable staging requires a newer compatible release channel')
  if(await digest(old)!==first.sha256||await digest(next)!==second.sha256||await profileFingerprint(profile)!==before)throw Error('Staging changed executable or profile')
  await phase('check',second)
  // Rollback uses only the original closed-profile backup; never run an older
  // release against the migrated profile. Keep the migrated profile separate.
  await rename(profile,join(root,'upgraded-profile'))
  await cp(backup,profile,{recursive:true,errorOnExist:true,force:false})
  if(await profileFingerprint(profile)!==before||await profileFingerprint(backup)!==before)throw Error('Restored backup identity mismatch')
  await phase('check',first)
  if(await digest(old)!==first.sha256||await digest(next)!==second.sha256||await digest(first.artifact)!==first.sha256||await digest(second.artifact)!==second.sha256)throw Error('Historical executable changed')
  report={schemaVersion:1,suite:'historical-portable-catalog-transition',ok:true,platform:process.platform,arch:process.arch,previous:{version:first.version,commit:first.commit,sha256:first.sha256},next:{version:second.version,commit:second.commit,sha256:second.sha256},checks:['catalog-account-identities','cookie-localstorage-persistence','closed-account-retained','graceful-shutdown','truncated-download-rejected','existing-destination-rejected','downgrade-staging-rejected','verified-side-by-side-staging','isolated-backup-rollback'],notRun:['removed-session-transition','revocation-transition','in-place-downgrade','power-loss-during-copy']}
}finally{await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})}
if(destination)await writeFile(resolve(destination),JSON.stringify(report)+'\n',{flag:'wx'})
console.log(JSON.stringify(report))
