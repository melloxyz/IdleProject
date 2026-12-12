// Verification-only substitution. Never included in a normal distribution.
import assert from 'node:assert/strict'
import {app} from 'electron'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {guardAccountPrivacyProfile} from '../src/main/accountPrivacyVerify'
import {liveViews} from '../src/main/views'
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
export async function verifyPerformance(win){
 assert.equal(app.isPackaged,false)
 assert.equal(process.env.IDLEPROJECT_VERIFY_RESULT,'1')
 assert.equal(process.env.IDLEPROJECT_VERIFY_PERFORMANCE,'1')
 assert.equal(process.env.IDLEPROJECT_AS4_IDLE_SHELL,'1')
 assert.equal(app.getPath('userData'),process.env.IDLEPROJECT_VERIFY_PROFILE)
 guardAccountPrivacyProfile(app.getPath('userData'))
 const wc=win.webContents
 let ready=false
 for(let i=0;i<400;i++){
  assert.ok(!wc.isDestroyed()&&!wc.isCrashed())
  if(wc.getURL()&&!wc.isLoadingMainFrame()){
   ready=await wc.executeJavaScript('Boolean(document.querySelector("#root")?.children.length && window.idleproject && document.querySelector("footer")) && window.idleproject.getState().then(s=>s.version===1 && Object.keys(s.accounts).length===0)').catch(()=>false)
   if(ready)break
  }
  await wait(25)
 }
 assert.equal(ready,true,'Idle shell readiness not observed')
 assert.equal(liveViews().size,0)
 console.log('AS4_IDLE_SHELL_READY')
 app.getAppMetrics()
 const started=performance.now(),samples=[]
 let previous=started
 for(let i=0;i<20;i++){
  while(performance.now()-previous<1000)await wait(Math.ceil(1000-(performance.now()-previous)))
  assert.ok(!wc.isDestroyed()&&!wc.isCrashed())
  assert.equal(liveViews().size,0)
  const metrics=[...new Map(app.getAppMetrics().map(item=>[item.pid,item])).values()]
  const sum=field=>metrics.reduce((n,m)=>n+m.memory[field],0)/1024
  const at=performance.now()
  samples.push({elapsedMs:at-started,processCount:metrics.length,cpu:metrics.reduce((n,m)=>n+m.cpu.percentCPUUsage,0),workingSetMiB:sum('workingSetSize'),privateMiB:metrics.every(m=>Number.isFinite(m.memory.privateBytes))?sum('privateBytes'):null,processPeakSumMiB:sum('peakWorkingSetSize')})
  previous=at
 }
 const report={schemaVersion:1,suite:'idle-shell-proxy',version:app.getVersion(),electronVersion:process.versions.electron,sessionCount:0,elapsedMs:performance.now()-started,samples}
 await writeFile(join(app.getPath('userData'),'idle-shell-result.json'),JSON.stringify(report),{flag:'wx'})
 console.log('AS4_IDLE_SHELL_DONE')
}
