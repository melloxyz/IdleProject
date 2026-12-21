import {spawn} from 'node:child_process'
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const scenario=process.argv[2],output=process.argv[3]
if(!['0','1','2'].includes(scenario)||!output)throw Error('Expected enabled account count (0/1/2) and fresh evidence output')
const root=await mkdtemp(join(tmpdir(),'be1-native-')),profile=join(root,'profile')
const nonce=randomBytes(16).toString('hex')
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version
function check(value,label){if(!value)throw Error('BE1 performance evidence: '+label)}
const metric=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0
const median=values=>{const sorted=[...values].sort((a,b)=>a-b),n=sorted.length;return (sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2}
const p95=values=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*0.95)-1]
let ok=false
try{
  await mkdir(profile)
  await writeFile(join(root,'fixture.json'),JSON.stringify({nonce,version,mode:'performance',accounts:Number(scenario)}),{flag:'wx'})
  const env={...process.env,IDLEPROJECT_VERIFY_RESULT:'1',IDLEPROJECT_VERIFY_PROFILE:profile,IDLEPROJECT_BROWSER_EXTENSION_NONCE:nonce,IDLEPROJECT_BE1_PERFORMANCE_ACCOUNTS:scenario}
  for(const key of ['ELECTRON_RUN_AS_NODE','PORTABLE_EXECUTABLE_DIR','IDLEPROJECT_VERIFY_PERFORMANCE','ELECTRON_RENDERER_URL'])delete env[key]
  console.log('Disposable performance fixture: '+root)
  const child=spawn(require('electron'),[resolve('.'),'--verify-isolation','--verify-browser-extensions','--verify-browser-extensions-update-performance'],{env,stdio:'inherit'})
  let timedOut=false
  const timer=setTimeout(()=>{timedOut=true;child.kill()},220000)
  try{
    const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)})
    check(!timedOut&&code===0,'exit '+code+' timeout='+timedOut)
    const raw=await readFile(join(profile,'browser-extension-performance.json'),'utf8')
    const r=JSON.parse(raw),count=Number(scenario)
    check(r.ok===true&&r.count===count&&typeof r.engine==='string'&&r.updates===2&&r.siteRequests===(count?3:2),'fixture identity and fetch counts')
    check(metric(r.startupMs)&&metric(r.fixtureReadyMs)&&Array.isArray(r.readyMs)&&r.readyMs.length===2&&r.readyMs.every(metric)&&metric(r.elapsedMs)&&r.elapsedMs>=120000,'timing')
    check(Array.isArray(r.samples)&&r.samples.length===120,'sample count')
    for(const [i,s] of r.samples.entries()){
      check(s.index===i+1&&s.deltaMs>=900&&s.deltaMs<=2500&&['cpu','workingSetMiB','processes','delayMs','rendererRoundTripMs'].every(k=>metric(s[k])),'sample '+(i+1))
      check(Number.isSafeInteger(s.processes)&&s.processes>0&&[s.gpuCpu,s.gpuWorkingSetMiB].every(v=>v===null||metric(v)),'process/gpu sample')
      check(s.accountStates?.length===2&&s.accountStates.every(x=>x==='measured'||x==='shared'),'account attribution')
      for(const field of ['ticks','extensionTicks','requests'])check(s[field]?.length===2&&s[field].every(x=>Number.isSafeInteger(x)&&x>=0),'counter shape')
      if(i>0)for(const field of ['ticks','extensionTicks','requests'])check(s[field].every((x,j)=>x>=r.samples[i-1][field][j]),'counter monotonicity')
    }
    check(Math.abs(r.samples.reduce((v,s)=>v+s.deltaMs,0)-r.elapsedMs)<=250,'elapsed reconciliation')
    for(let i=0;i<2;i++){
      check(Number.isSafeInteger(r.tickDeltas[i])&&r.tickDeltas[i]>=Math.floor(r.elapsedMs/100*0.6),'page ticks')
      check(i<count?r.extensionDeltas[i]>=Math.floor(r.elapsedMs/1000*0.6)&&r.requestDeltas[i]>0:r.extensionDeltas[i]===0&&r.requestDeltas[i]===0,'extension workload isolation')
    }
    check(count?r.disable?.neighborUnchanged===true&&metric(r.disable.unloadMs)&&metric(r.disable.reopenMs)&&r.disable.quietMs>=6000:r.disable===null,'targeted disable')
    const cpu=r.samples.map(s=>s.cpu),ram=r.samples.map(s=>s.workingSetMiB),processes=r.samples.map(s=>s.processes)
    const summary={count,engine:r.engine,samples:120,cpuMedian:median(cpu),cpuP95:p95(cpu),workingSetMedianMiB:median(ram),workingSetPeakMiB:Math.max(...ram),workingSetFirstMiB:median(ram.slice(0,12)),workingSetLastMiB:median(ram.slice(-12)),processMin:Math.min(...processes),processMax:Math.max(...processes),timerDelayP95Ms:p95(r.samples.map(s=>s.delayMs)),rendererRoundTripP95Ms:p95(r.samples.map(s=>s.rendererRoundTripMs)),startupMs:r.startupMs,readyMs:r.readyMs,tickDeltas:r.tickDeltas,extensionDeltas:r.extensionDeltas,requestDeltas:r.requestDeltas,disable:r.disable}
    await writeFile(resolve(output),JSON.stringify({raw:r,summary},null,2),{flag:'wx'})
    console.log('BE1 PERF '+JSON.stringify(summary))
    ok=true
  }finally{clearTimeout(timer)}
}finally{
  if(ok)await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:500})
  else console.error('Failed synthetic performance fixture preserved: '+root)
}
