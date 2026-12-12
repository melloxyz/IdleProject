// Matched isolated source builds. Do not modify the candidate's normal out/ or package artifacts.
import {spawn,execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {mkdtemp,mkdir,lstat,realpath,readFile,writeFile,copyFile,symlink,unlink,rmdir,rm} from 'node:fs/promises'
import {tmpdir,freemem,totalmem,cpus,release} from 'node:os'
import {join,resolve,dirname,relative,isAbsolute,sep} from 'node:path'
import {compareIdleShellRuns} from './idle-shell-evidence.mjs'
import {summarizeSustained} from './performance-sustained-gate.mjs'
import {summarizeCompanion} from './companion-sustained-gate.mjs'
import {selectComparisonIdentity,publicBenchmarkFailure} from './matched-performance-identity.mjs'
const [scenario,destination,baselineInput,...extra]=process.argv.slice(2)
const plans={
 idle:{guard:'IDLEPROJECT_AS4_IDLE_SHELL_BUILD',config:'idle-shell.config.mjs',runner:'verify-idle-shell.mjs',order:['baseline','candidate','candidate','baseline'],timeout:120000},
 core:{guard:'IDLEPROJECT_VERIFY_SUSTAINED_BUILD',config:'performance-sustained.config.mjs',runner:'verify-performance-sustained.mjs',order:['baseline','candidate'],timeout:480000},
 companion:{guard:'IDLEPROJECT_VERIFY_COMPANION_BUILD',config:'companion-sustained.config.mjs',runner:'verify-companion-sustained.mjs',order:['baseline','candidate'],timeout:960000}
}
if(!Object.hasOwn(plans,scenario)||!destination||extra.length)throw Error('Expected idle|core|companion, fresh external evidence directory and optional exact hosted baseline')
const plan=plans[scenario],root=resolve('.'),dest=resolve(destination)
const rel=relative(root,dest)
if(rel===''||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)))throw Error('Evidence directory must be outside candidate checkout')
const mib=n=>Math.round(n/1048576)
function preflight(){
 const free=mib(freemem())
 if(free<4096)throw Error('Development test preflight below 4096 MiB (available '+free+' MiB); not a product requirement')
 return free
}
const initialFree=preflight()
const req=createRequire(import.meta.url)
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:1024*1024}).trim()
const commit=git('rev-parse','HEAD'),initialStatus=git('--no-optional-locks','status','--porcelain=v1','--untracked-files=all')
const version=JSON.parse(await readFile('package.json','utf8')).version
let isAncestor=false
if(typeof baselineInput==='string'&&/^[a-f0-9]{40}$/.test(baselineInput)){
 try{git('merge-base','--is-ancestor',baselineInput,commit);isAncestor=true}catch{/* Invalid ancestor fails identity check. */}
}
const identity=selectComparisonIdentity({commit,status:initialStatus,baseline:baselineInput,githubActions:process.env.GITHUB_ACTIONS,runnerEnvironment:process.env.RUNNER_ENVIRONMENT,githubSha:process.env.GITHUB_SHA,scenario,isAncestor})
const baselineVersion=JSON.parse(git('show',identity.baseline+':package.json')).version
const hash=async p=>createHash('sha256').update(await readFile(p)).digest('hex')
const changed=[...new Set([...git('diff','--name-only','HEAD','--','src').split(/\r?\n/),...git('ls-files','--others','--exclude-standard','--','src').split(/\r?\n/)].filter(Boolean))]
const allowed=new Set(['src/main/index.ts','src/main/privacyRestartVerify.ts','src/main/securityVerify.ts','src/shared/privacyRestartPolicy.ts','src/shared/privacyRestartPolicy.test.ts'])
if(changed.some(p=>!allowed.has(p)))throw Error('Unexpected candidate runtime change; review overlay before benchmark')
const overlays=Object.fromEntries(await Promise.all(changed.map(async p=>[p,await hash(join(root,p))])))
const lockHash=await hash(join(root,'pnpm-lock.yaml'))
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(idleproject_|electron_|portable_executable_dir$|node_options$|node_env$|gh_token$|github_token$)/i.test(k)))
const temp=await mkdtemp(join(await realpath(tmpdir()),'ip-as4-bench-')),links=[]
const report={schemaVersion:1,suite:'as4-matched-source-performance',scenario,commit,version,baselineCommit:identity.baseline,baselineVersion,localOnly:identity.localOnly,sourceOverlay:overlays,lockHash,environment:{platform:process.platform,arch:process.arch,os:release(),cpu:cpus()[0]?.model,logicalCpus:cpus().length,totalRamMiB:mib(totalmem()),initialAvailableMiB:initialFree,node:process.version,electron:JSON.parse(await readFile(req.resolve('electron/package.json'),'utf8')).version},builds:{},runs:[]}
async function execute(file,args,cwd,environment,timeoutMs,failureFile){
 const child=spawn(file,args,{cwd,env:environment,stdio:['ignore','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'})
 let size=0,overflow=false,timedOut=false
 const captured=[[],[]]
 let progressTail=''
 const emitProgress=chunk=>{
  const lines=(progressTail+chunk.toString('utf8')).split(/\r?\n/)
  progressTail=lines.pop().slice(-256)
  for(const line of lines)if(/^(?:Sustained phase ready: (?:visible|hidden)|Sustained fixture completed: (?:visible|hidden); 120 samples)$/.test(line))console.log(line)
 }
 const stop=()=>{
  if(!child.pid)return
  try{if(process.platform==='win32')execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',timeout:15000,windowsHide:true});else process.kill(-child.pid,'SIGKILL')}catch{child.kill()}
 }
 for(const [i,stream] of [child.stdout,child.stderr].entries())stream.on('data',b=>{size+=b.length;if(size>8*1024*1024){if(!overflow){overflow=true;stop()}}else{captured[i].push(b);if(i===0)emitProgress(b)}})
 const timer=setTimeout(()=>{timedOut=true;stop()},timeoutMs)
 try{
  const code=await new Promise((ok,reject)=>{child.once('error',reject);child.once('close',ok)})
  if(code!==0||timedOut||overflow){
   if(failureFile){
    const stdout=Buffer.concat(captured[0]).toString('utf8'),stderr=Buffer.concat(captured[1]).toString('utf8')
    const diagnostic={code,timedOut,overflow,...(identity.localOnly?{stdout,stderr}:publicBenchmarkFailure(stdout+'\n'+stderr))}
    await writeFile(failureFile,JSON.stringify(diagnostic)+'\n',{flag:'wx'})
   }
   throw Error('Benchmark subprocess failed: '+code+'; timeout='+timedOut+'; outputLimit='+overflow+(failureFile?'; diagnostic saved':''))
  }
 }finally{clearTimeout(timer)}
}
async function removeLinks(){
 for(const link of links){
  const stat=await lstat(link)
  if(!stat.isSymbolicLink())throw Error('Unexpected dependency link identity')
  if(process.platform==='win32')await rmdir(link);else await unlink(link)
 }
}
try{
 await mkdir(dest)
 const fixtures=scenario==='idle'?['idle-shell.config.mjs','idle-shell-fixture.mjs','idle-shell-evidence.mjs','verify-idle-shell.mjs']:scenario==='core'?['performance-sustained.config.mjs','performance-sustained-fixture.mjs','sustained-window-phase.mjs','verify-performance-sustained.mjs','performance-sustained-gate.mjs']:['companion-sustained.config.mjs','companion-sustained-fixture.mjs','companion-sustained-controls.mjs','verify-companion-sustained.mjs','companion-sustained-gate.mjs']
 report.fixtureHashes=Object.fromEntries(await Promise.all(fixtures.map(async name=>[name,await hash(join(root,'scripts',name))])))
 const bin=join(dirname(req.resolve('electron-vite/package.json')),'bin','electron-vite.js')
 for(const side of ['baseline','candidate']){
  const free=preflight(),source=join(temp,side)
  await mkdir(source)
  const archive=join(temp,side+'.tar'),sourceCommit=side==='baseline'?identity.baseline:identity.candidate,sourceVersion=side==='baseline'?baselineVersion:version
  execFileSync('git',['archive','--format=tar','--output='+archive,sourceCommit],{stdio:'ignore',timeout:60000,windowsHide:true})
  execFileSync('tar',['-xf',archive,'-C',source],{stdio:'ignore',timeout:60000,windowsHide:true})
  if(await hash(join(source,'pnpm-lock.yaml'))!==lockHash||JSON.parse(await readFile(join(source,'package.json'),'utf8')).version!==sourceVersion)throw Error('Source lockfile or version mismatch')
  if(side==='candidate')for(const name of changed){const path=join(source,name);await copyFile(join(root,name),path);if(await hash(path)!==overlays[name])throw Error('Overlay changed')}
  for(const name of fixtures){const path=join(source,'scripts',name);await copyFile(join(root,'scripts',name),path);if(await hash(path)!==report.fixtureHashes[name])throw Error('Fixture identity changed')}
  const link=join(source,'node_modules')
  await symlink(await realpath(join(root,'node_modules')),link,process.platform==='win32'?'junction':'dir');links.push(link)
  await execute(process.execPath,[bin,'build','--config','scripts/'+plan.config],source,{...env,[plan.guard]:'1'},180000,join(dest,side+'-build-failure.json'))
  report.builds[side]={commit:sourceCommit,version:sourceVersion,mainSha256:await hash(join(source,'out/main/index.js')),preloadSha256:await hash(join(source,'out/preload/index.cjs')),rendererSha256:await hash(join(source,'out/renderer/index.html')),availableBeforeMiB:free}
  console.log('Matched '+scenario+' '+side+' verification build PASS')
 }
 for(const [i,side] of plan.order.entries()){
  const availableBeforeMiB=preflight(),source=join(temp,side),file=join(dest,side+'-'+(i+1)+'.json')
  const started=Date.now()
  let minAvailableMiB=availableBeforeMiB
  const memory=setInterval(()=>{minAvailableMiB=Math.min(minAvailableMiB,mib(freemem()))},1000)
  try{await execute(process.execPath,['scripts/'+plan.runner,file],source,env,plan.timeout,join(dest,side+'-'+(i+1)+'-failure.json'))}
  finally{clearInterval(memory)}
  const stat=await lstat(file)
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2*1024*1024)throw Error('Invalid benchmark output')
  const raw=JSON.parse(await readFile(file,'utf8'))
  const summary=scenario==='idle'?raw:scenario==='core'?summarizeSustained(raw):summarizeCompanion(raw)
  report.runs.push({side,index:i+1,availableBeforeMiB,minAvailableMiB,availableAfterMiB:mib(freemem()),durationMs:Date.now()-started,rawSha256:await hash(file),...(scenario==='idle'?summary:{summary})})
  console.log('Matched '+scenario+' '+side+' sample PASS')
 }
 if(scenario==='idle')report.comparison=compareIdleShellRuns(report.runs)
 else report.comparison={method:'One matched A/B pair; descriptive, not ABBA or a regression certification',baseline:report.runs[0].summary,candidate:report.runs[1].summary}
 for(const [side,build] of Object.entries(report.builds))for(const [field,file] of [['mainSha256','out/main/index.js'],['preloadSha256','out/preload/index.cjs'],['rendererSha256','out/renderer/index.html']])if(await hash(join(temp,side,file))!==build[field])throw Error('Fixture build changed')
 for(const [name,sha] of Object.entries(report.fixtureHashes))if(await hash(join(root,'scripts',name))!==sha)throw Error('Benchmark fixture changed')
 for(const [name,sha] of Object.entries(overlays))if(await hash(join(root,name))!==sha)throw Error('Candidate overlay changed')
 if(git('rev-parse','HEAD')!==commit||git('--no-optional-locks','status','--porcelain=v1','--untracked-files=all')!==initialStatus||await hash(join(root,'pnpm-lock.yaml'))!==lockHash)throw Error('Candidate checkout changed')
}finally{
 // Detach owned shared dependency junctions before removing temporary source copies.
 await removeLinks()
 await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:500})
}
await writeFile(join(dest,'comparison.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify(report.comparison))
