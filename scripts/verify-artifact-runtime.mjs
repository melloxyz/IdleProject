// Test the actual distribution bytes, not electron-builder's unpacked sibling.
import {spawn,execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {mkdtemp,mkdir,lstat,realpath,readFile,copyFile,chmod,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve,basename,relative,isAbsolute,sep} from 'node:path'
import {expectedArtifacts} from './artifact-security-gate.mjs'
import {makeArtifactRuntimeReport,runtimeMethod} from './artifact-runtime-evidence.mjs'
import {classifySecurityFailure} from './source-security-evidence.mjs'

const [target,artifact,destination,...extra]=process.argv.slice(2)
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
const targets=expectedArtifacts(version)
if(!Object.hasOwn(targets,target)||!artifact||!destination||extra.length)throw Error('Expected target, exact artifact and fresh evidence path')
const spec=targets[target],source=resolve(artifact)
if(spec.platform!==process.platform||spec.arch!==process.arch||basename(source)!==spec.name)throw Error('Artifact target must match native runner and exact filename')
const hosted=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'
if(target!=='win-portable'&&!hosted)throw Error('Installer, AppImage and DMG probes require disposable GitHub-hosted runners')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true}).trim()
const snapshot=()=>({commit:git('rev-parse','HEAD'),status:git('--no-optional-locks','status','--porcelain=v1','--untracked-files=all')})
const initial=snapshot(),clean=initial.status===''
if(hosted&&(!clean||initial.commit!==process.env.GITHUB_SHA))throw Error('Expected clean exact hosted checkout')
const tempBase=await realpath(tmpdir())
if(target==='win-setup'&&(tempBase!==await realpath(process.env.RUNNER_TEMP)||/\s/.test(tempBase)))throw Error('NSIS requires short disposable runner temp root')
const root=await mkdtemp(join(tempBase,'ip-artifact-'))
const inside=(parent,path)=>{const rel=relative(parent,path);return rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel)}
async function regular(path,parent){
  const stat=await lstat(path)
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size<1)throw Error('Expected regular runtime artifact file')
  const actual=await realpath(path)
  if(parent&&!inside(await realpath(parent),actual))throw Error('Runtime executable escaped disposable artifact root')
  return actual
}
async function digest(path){
  await regular(path)
  const hash=createHash('sha256')
  for await(const chunk of createReadStream(path))hash.update(chunk)
  return hash.digest('hex')
}
const env={...process.env}
for(const key of Object.keys(env))if(/^idleproject_|^electron_|^portable_executable_dir$|^node_options$|^gh_token$|^github_token$/i.test(key))delete env[key]
async function run(file,args,{cwd=root,environment=env,timeoutMs=180000,report=false}={}){
  const child=spawn(file,args,{cwd,env:environment,stdio:['ignore','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'})
  const out=[],errors=[];let size=0,overflow=false,timedOut=false
  const stop=()=>{
    if(!child.pid)return
    try{if(process.platform==='win32')execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',timeout:15000,windowsHide:true});else process.kill(-child.pid,'SIGKILL')}catch{child.kill()}
  }
  for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{
    size+=b.length
    if(size>8*1024*1024){if(!overflow){overflow=true;stop()}}
    else (stream===child.stdout?out:errors).push(b)
  })
  const timer=setTimeout(()=>{timedOut=true;stop()},timeoutMs)
  try{
    const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',ok)})
    if(code!==0||overflow||timedOut)throw Error('Artifact runtime '+target+' failed (exit '+code+'; timeout='+timedOut+'; outputLimit='+overflow+'; category='+classifySecurityFailure(Buffer.concat(errors).toString('utf8'))+')')
    return report?Buffer.concat(out).toString('utf8'):''
  }finally{clearTimeout(timer)}
}
let mounted=false,mount,report
try{
  const sha256=await digest(source),staged=join(root,spec.name)
  await copyFile(source,staged)
  if(await digest(staged)!==sha256)throw Error('Staged artifact hash mismatch')
  let executable
  if(target==='win-portable')executable=staged
  else if(target==='win-setup'){
    const install=join(root,'install')
    if(/\s/.test(install))throw Error('NSIS fixture install path contains whitespace')
    await run(staged,['/S','/currentuser','/D='+install])
    executable=await regular(join(install,'IdleProject.exe'),install)
  }else if(target==='linux-appimage'){
    await chmod(staged,0o700)
    // Extract the exact AppImage itself, not dist/linux-unpacked. Preserve Chromium sandbox.
    await run(staged,['--appimage-extract'])
    const extracted=join(root,'squashfs-root')
    executable=await regular(join(extracted,'idleproject'),extracted)
    const helper=await regular(join(extracted,'chrome-sandbox'),extracted)
    await run('sudo',['-n','chown','root:root',helper])
    await run('sudo',['-n','chmod','4755',helper])
    const stat=await lstat(helper)
    if(stat.uid!==0||stat.gid!==0||(stat.mode&0o7777)!==0o4755)throw Error('Packaged sandbox helper is not configured')
  }else{
    mount=join(root,'mount')
    await mkdir(mount)
    // Mark the attempt before attach: an interrupted attach must not lead to recursive deletion of a volume.
    mounted=true
    await run('hdiutil',['attach','-readonly','-nobrowse','-noautoopen','-mountpoint',mount,staged])
    executable=await regular(join(mount,'IdleProject.app','Contents','MacOS','IdleProject'),mount)
    const arch=execFileSync('lipo',['-archs',executable],{encoding:'utf8',timeout:15000}).trim()
    if(arch!==(spec.arch==='x64'?'x86_64':'arm64'))throw Error('Unexpected DMG executable architecture')
  }
  const verifyEnv={...env,IDLEPROJECT_UI_INSPECTOR:'1',IDLEPROJECT_AS3_PACKAGED_INSPECTOR_CHECK:'1'}
  const output=await run(process.execPath,[resolve('scripts/verify-isolation.mjs'),executable,...(target==='win-portable'?['--portable']:[])],{cwd:resolve('.'),environment:verifyEnv,timeoutMs:720000,report:true})
  const after=snapshot()
  if(after.commit!==initial.commit||after.status!==initial.status||await digest(staged)!==sha256||await digest(source)!==sha256)throw Error('Artifact or source identity changed during verification')
  report=makeArtifactRuntimeReport({target,...spec,version,commit:initial.commit,sha256,clean,method:runtimeMethod(target)},output)
}finally{
  // Never recursively remove a mounted volume; fail if detach did not complete.
  if(mounted)await run('hdiutil',['detach',mount])
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})
}
await writeFile(resolve(destination),JSON.stringify(report)+'\n',{flag:'wx'})
console.log(JSON.stringify(report))
