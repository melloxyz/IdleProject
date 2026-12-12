// Native catalog persistence across exact distribution artifacts, not full privacy/revocation upgrade.
import {spawn,execFileSync} from 'node:child_process'
import {createHash,randomBytes} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {mkdtemp,mkdir,copyFile,readFile,writeFile,rm,realpath,lstat,chmod} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve,basename,relative,isAbsolute,sep} from 'node:path'
import {expectedArtifacts} from './artifact-security-gate.mjs'
import {verifyReleaseArtifact} from './release-trust.mjs'
import {validateTransition,verifyTransitionPhase} from './release-transition.mjs'
import {makeCatalogTransitionReport,transitionMethod} from './catalog-transition-evidence.mjs'

const [target,previousArtifact,previousManifest,tag,previousCommit,candidateArtifact,expectedHash,destination,...extra]=process.argv.slice(2)
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
const targets=expectedArtifacts(version)
if(!Object.hasOwn(targets,target)||!previousArtifact||!previousManifest||!tag||!previousCommit||!candidateArtifact||!expectedHash||!destination||extra.length)throw Error('Expected target, previous artifact/manifest/tag/commit, candidate artifact/hash and report path')
const spec=targets[target],candidate=resolve(candidateArtifact)
if(spec.platform!==process.platform||spec.arch!==process.arch||basename(candidate)!==spec.name)throw Error('Artifact must match native runner and exact filename')
const hosted=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'
if(target!=='win-portable'&&!hosted)throw Error('Non-Portable transitions require disposable GitHub-hosted runners')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:1024*1024}).trim()
const snapshot=()=>({commit:git('rev-parse','HEAD'),status:git('--no-optional-locks','status','--porcelain=v1','--untracked-files=all')})
const initial=snapshot(),clean=initial.status===''
if(hosted&&(!clean||initial.commit!==process.env.GITHUB_SHA))throw Error('Expected exact clean hosted source')
if(git('rev-parse','refs/tags/'+tag+'^{commit}')!==previousCommit)throw Error('Baseline tag mismatch')
const previous=await verifyReleaseArtifact({artifact:resolve(previousArtifact),checksum:resolve(previousManifest),tag,sha:previousCommit})
if(previous.name!==expectedArtifacts(previous.version)[target].name||previousCommit===initial.commit)throw Error('Baseline target or commit mismatch')
validateTransition(previous,{version,sha256:expectedHash})
const inside=(parent,path)=>{const rel=relative(parent,path);return rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel)}
async function regular(path,parent){
 const st=await lstat(path)
 if(!st.isFile()||st.isSymbolicLink()||st.size<1)throw Error('Expected regular artifact file')
 const actual=await realpath(path)
 if(parent&&!inside(await realpath(parent),actual))throw Error('Executable escaped owned artifact root')
 return actual
}
async function digest(path){
 await regular(path)
 const h=createHash('sha256')
 for await(const chunk of createReadStream(path))h.update(chunk)
 return h.digest('hex')
}
if(await digest(candidate)!==expectedHash)throw Error('Candidate digest mismatch')
const base=await realpath(tmpdir())
if(target==='win-setup'&&(base!==await realpath(process.env.RUNNER_TEMP)||/\s/.test(base)))throw Error('Expected short hosted installer temp')
const root=await mkdtemp(join(base,'idleproject-catalog-restart-'))
const portable=target==='win-portable',profile=join(root,portable?'IdleProject-data':'profile'),nonce=randomBytes(16).toString('hex')
const env={...process.env}
for(const key of Object.keys(env))if(/^idleproject_|^electron_|^portable_executable_dir$|^node_options$|^gh_token$|^github_token$/i.test(key))delete env[key]
const mounts=[],staged=[],phases=[]
async function run(file,args,{cwd=root,environment=env,timeoutMs=180000}={}){
 const child=spawn(file,args,{cwd,env:environment,stdio:['ignore','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'})
 let bytes=0,overflow=false,timedOut=false
 const buffers=[]
 const stop=()=>{
  if(!child.pid)return
  try{if(process.platform==='win32')execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',timeout:15000,windowsHide:true});else process.kill(-child.pid,'SIGKILL')}catch{child.kill()}
 }
 for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{bytes+=b.length;if(bytes>8*1024*1024){if(!overflow){overflow=true;stop()}}else buffers.push(b)})
 const timer=setTimeout(()=>{timedOut=true;stop()},timeoutMs)
 try{
  const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',ok)})
  const output=Buffer.concat(buffers).toString('utf8')
  if(code!==0||timedOut||overflow)throw Error('Catalog artifact transition process failed: exit '+code+'; timeout='+timedOut+'; outputLimit='+overflow)
  if([nonce,nonce+'-0',nonce+'-1'].flatMap(v=>[v,Buffer.from(v).toString('base64'),Buffer.from(v).toString('base64url')]).some(v=>output.includes(v)))throw Error('Synthetic catalog marker in launcher output')
 }finally{clearTimeout(timer)}
}
async function prepare(item,side){
 const copy=join(root,item.name)
 await copyFile(item.source,copy)
 if(await digest(copy)!==item.sha256)throw Error('Staged transition artifact mismatch')
 staged.push({copy,source:item.source,sha256:item.sha256})
 if(portable)return copy
 if(target==='win-setup'){
  // Both installers run against the same disposable installation directory.
  const install=join(root,'install')
  await run(copy,['/S','/currentuser','/D='+install])
  return regular(join(install,'IdleProject.exe'),install)
 }
 const work=join(root,side);await mkdir(work)
 if(target==='linux-appimage'){
  await chmod(copy,0o700)
  await run(copy,['--appimage-extract'],{cwd:work})
  const extracted=join(work,'squashfs-root'),helper=await regular(join(extracted,'chrome-sandbox'),extracted)
  await run('sudo',['-n','chown','root:root',helper])
  await run('sudo',['-n','chmod','4755',helper])
  const st=await lstat(helper)
  if(st.uid!==0||st.gid!==0||(st.mode&0o7777)!==0o4755)throw Error('Sandbox helper configuration failed')
  return regular(join(extracted,'idleproject'),extracted)
 }
 const mount=join(work,'mount');await mkdir(mount);mounts.push(mount)
 await run('hdiutil',['attach','-readonly','-nobrowse','-noautoopen','-mountpoint',mount,copy])
 const executable=await regular(join(mount,'IdleProject.app','Contents','MacOS','IdleProject'),mount)
 if(execFileSync('lipo',['-archs',executable],{encoding:'utf8',timeout:15000}).trim()!==(spec.arch==='x64'?'x86_64':'arm64'))throw Error('DMG architecture mismatch')
 return executable
}
async function probe(executable,phase,itemVersion){
 await writeFile(join(root,'restart-fixture.json'),JSON.stringify({nonce,portable,version:itemVersion}),{flag:phase==='seed'?'wx':'w'})
 for(const file of ['catalog-restart-result.json','isolation-result.json'])await rm(join(profile,file),{force:true})
 const environment={...env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_CATALOG_RESTART_NONCE:nonce}
 if(!portable)environment.IDLEPROJECT_VERIFY_PROFILE=profile
 await run(executable,['--verify-isolation','--verify-catalog-restart-'+phase],{environment,timeoutMs:120000})
 const read=async name=>{
  const path=join(profile,name),st=await lstat(path)
  if(!st.isFile()||st.isSymbolicLink()||st.size>4096)throw Error('Invalid catalog transition evidence')
  return JSON.parse(await readFile(path,'utf8'))
 }
 verifyTransitionPhase({result:await read('catalog-restart-result.json'),shutdown:await read('isolation-result.json'),nonce,phase,version:itemVersion,portable})
 phases.push(phase)
 console.log('Catalog artifact '+target+' '+phase+' '+itemVersion+' PASS')
}
let report
try{
 await mkdir(profile)
 const old=await prepare({...previous,source:resolve(previousArtifact)},'previous')
 await probe(old,'seed',previous.version)
 const next=await prepare({name:spec.name,source:candidate,sha256:expectedHash},'candidate')
 await probe(next,'check',version)
 for(const item of staged)if(await digest(item.copy)!==item.sha256||await digest(item.source)!==item.sha256)throw Error('Transition artifact changed')
 const after=snapshot()
 if(after.commit!==initial.commit||after.status!==initial.status)throw Error('Transition checkout changed')
 report=makeCatalogTransitionReport({target,...spec,version,commit:initial.commit,sha256:expectedHash,clean,method:transitionMethod(target),previous:{...previous,commit:previousCommit}},phases)
}finally{
 for(const mount of mounts.reverse())await run('hdiutil',['detach',mount])
 await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})
}
await writeFile(resolve(destination),JSON.stringify(report)+'\n',{flag:'wx'})
console.log(JSON.stringify(report))
