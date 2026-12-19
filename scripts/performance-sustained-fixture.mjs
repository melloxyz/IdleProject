import { app } from 'electron'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { liveViews } from '../src/main/views'
import { collectMetrics } from '../src/main/metrics'
import { createSustainedPhaseTracker } from './performance-sustained-transition.mjs'
import { createSustainedReadiness, readinessFailureEvidence } from './performance-sustained-readiness.mjs'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const count = 4
function reportSustainedFailure(context) {
  try { console.error('UP3_READINESS_FAILURE '+JSON.stringify(readinessFailureEvidence(context))) }
  catch { /* preserve the original verification failure */ }
}

export async function verifyPerformance(win) {
  if (process.env.IDLEPROJECT_VERIFY_RESULT !== '1' ||
      process.env.IDLEPROJECT_VERIFY_SUSTAINED !== '1' ||
      !process.env.IDLEPROJECT_VERIFY_PROFILE) throw Error('Isolated sustained verification required')
  const server = createServer((_req,res) => {
    res.writeHead(200, {'Content-Type':'text/html','Cache-Control':'no-store'})
    res.end('<!doctype html><title>Idle fixture</title><div id="tick"></div><script>window.ticks=0;setInterval(()=>{window.ticks++;document.getElementById("tick").textContent=String(window.ticks)},100)</script>')
  })
  try {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const url = 'http://127.0.0.1:' + address.port + '/'
    const shell = win.webContents
    const run = js => shell.executeJavaScript(js)
    const dispatch = action => run('window.idleproject.dispatch('+JSON.stringify(action)+')')
    for (let i=0;i<100 && (shell.isLoadingMainFrame() || !shell.getURL());i++) await wait(100)
    const state = await dispatch({type:'tab/create',name:'Sustained fixture',baseUrl:url})
    const tabId = state.tabs[0].id
    while (liveViews().size < count) {
      const next = await dispatch({type:'account/create',tabId})
      const id = next.tabs[0].accountOrder.at(-1)
      await dispatch({type:'account/setStatus',id,status:'running'})
    }
    for (let i=0;i<100 && [...liveViews().values()].some(v=>v.view.webContents.isLoadingMainFrame() || v.view.webContents.getURL()!==url);i++) await wait(100)
    const items = [...liveViews()]
    assert.equal(items.length,count)
    assert.equal(new Set(items.map(([,v])=>v.view.webContents.session)).size,count)
    for (let i=0;i<items.length;i++) {
      const contents = items[i][1].view.webContents
      assert.equal(contents.getURL(),url)
      assert.equal(await contents.executeJavaScript('localStorage.getItem("pc7-sustained-marker")'),null)
      await contents.executeJavaScript('localStorage.setItem("pc7-sustained-marker",'+JSON.stringify(String(i))+')')
    }
    const checkAccounts = async () => {
      const snapshot = await run('window.idleproject.getState()')
      assert.equal(liveViews().size,count)
      for (let i=0;i<items.length;i++) {
        const [id, item] = items[i]
        assert.equal(snapshot.accounts[id]?.status,'running')
        assert.equal(liveViews().get(id),item)
        const contents = item.view.webContents
        assert.ok(!contents.isDestroyed() && !contents.isCrashed())
        assert.equal(contents.getURL(),url)
        assert.equal(await contents.executeJavaScript('localStorage.getItem("pc7-sustained-marker")'),String(i))
      }
    }
    const ticks = () => Promise.all(items.map(([,item])=>item.view.webContents.executeJavaScript('window.ticks')))
    const current = await run('window.idleproject.getState()')
    const phases = []
    for (const name of ['visible','hidden']) {
      if (name === 'visible') win.showInactive()
      else win.hide()
      await wait(1000)
      let prime=null,previous=null,observed=null,before,readiness,stage='prime',readinessAttempt=0
      try {
        assert.equal(win.isVisible(),name === 'visible')
        await checkAccounts()
        prime=collectMetrics(liveViews(),{accounts:current.accounts,shell}) // existing prime
        previous=prime
        const readinessTracker=createSustainedReadiness(prime,{visibilityVerified:true,accountsVerified:true})
        while(!readinessTracker.done){
          stage='readiness-check'
          readinessAttempt++
          observed=null
          const scheduled=performance.now()
          await wait(1000)
          const delayMs=Math.max(0,performance.now()-scheduled-1000)
          assert.equal(win.isVisible(),name === 'visible')
          const checkStart=performance.now()
          await checkAccounts()
          before=await ticks() // only the FINAL readiness baseline enters timed minTicks
          const checkMs=performance.now()-checkStart
          stage='readiness'
          observed=collectMetrics(liveViews(),{accounts:current.accounts,shell})
          assert.equal(win.isVisible(),name === 'visible')
          readinessTracker.observe(observed,{visibilityVerified:true,accountsVerified:true,delayMs,checkMs})
          previous=observed
        }
        readiness=readinessTracker.finish()
      } catch(error) {
        reportSustainedFailure({phase:name,stage,attempt:readinessAttempt,prime,previous,current:observed})
        throw error
      }
      const tracker=createSustainedPhaseTracker(previous) // last complete readiness observation
      const started = performance.now(), samples = []
      console.log('Sustained readiness complete: '+name+'; '+readiness.classification+'; '+readiness.attemptCount+' observations; '+readiness.elapsedMs+' ms')
      let metricsMessagesSent = 0, transition = null, timedAttempt=0
      while (!tracker.done) {
        timedAttempt++
        let payload=null
        try {
          const scheduled = performance.now()
          await wait(1000)
          const delayMs = Math.max(0,performance.now()-scheduled-1000)
          assert.equal(win.isVisible(),name === 'visible')
          payload = collectMetrics(liveViews(),{accounts:current.accounts,shell})
          const {kind,...timing}=tracker.observe(payload)
          // Verification startup bypasses the normal scheduler. Exercise its
          // metrics IPC only for complete visible samples; hidden sampling is instrumentation.
          if (kind==='complete' && name === 'visible') {
            shell.send('idleproject:metrics',payload)
            metricsMessagesSent++
          }
          const ipcStart = performance.now()
          const snapshot = await run('window.idleproject.getState()')
          const ipcMs = performance.now()-ipcStart
          assert.ok(items.every(([id])=>snapshot.accounts[id]?.status==='running'))
          const sample={...timing,cpu:kind==='complete'?payload.aggregate.cpu:null,workingSetMiB:payload.aggregate.memoryBytes/1048576,ipcMs,delayMs}
          if(kind==='complete') samples.push(sample)
          else {
            transition=sample
            console.log('Sustained GPU transition observed: '+JSON.stringify({phase:name,...sample}))
          }
          previous=payload
        } catch(error) {
          reportSustainedFailure({phase:name,stage:'timed',attempt:timedAttempt,prime,previous,current:payload})
          throw error
        }
      }
      const {attemptCount,transitionProof}=tracker.finish()
      assert.equal(samples.length,120)
      assert.equal(Boolean(transition),Boolean(transitionProof))
      if(transition)transition={...transition,proof:transitionProof}
      const after = await ticks()
      const elapsedMs = performance.now()-started
      await checkAccounts()
      phases.push({name,readiness,elapsedMs,minTicks:Math.min(...after.map((v,i)=>v-before[i])),metricsMessagesSent,attemptCount,samples,transition})
      console.log('Sustained fixture completed: '+name+'; 120 complete samples; '+attemptCount+' attempts')
    }
    // Validate actual renderer text outside the timed measurement phases.
    // Send known payloads over the existing main-to-renderer metrics IPC.
    win.showInactive()
    const until = async (predicate, label) => {
      for (let i=0;i<100;i++) {
        if (await predicate()) return
        await wait(100)
      }
      throw Error('Renderer metric verification timeout: '+label)
    }
    const ids = items.map(([id])=>id)
    const readLabels = () => run('(()=>({accounts:Object.fromEntries([...document.querySelectorAll("[data-account-metrics]")].map(e=>[e.dataset.accountMetrics,[...e.children].map(x=>x.textContent.trim())])),aggregate:Object.fromEntries([...document.querySelectorAll("[data-aggregate-metric]")].map(e=>[e.dataset.aggregateMetric,e.textContent.trim()]))}))()')
    const mib=1048576
    const fixture = {at:Date.now(),perAccount:Object.fromEntries(ids.map((id,i)=>[id,{state:'measured',cpu:i+1,memoryBytes:(100+i)*mib,lastActivityAt:null}])),aggregate:{cpu:10,memoryBytes:406*mib,gpuCpu:null,gpuMemoryBytes:null,fps:null,uptimeMs:7200000}}
    const matches = (labels,id,cpu,ram) => labels.accounts[id]?.[0]?.endsWith(' '+cpu) && labels.accounts[id]?.[1]?.endsWith(' '+ram)
    shell.send('idleproject:metrics',fixture)
    await until(async()=>{const labels=await readLabels();return ids.every((id,i)=>matches(labels,id,(i+1)+'.0%',(100+i)+' MB')) && labels.aggregate.cpu?.endsWith(' 10%') && labels.aggregate.ram?.endsWith(' 406 MB') && labels.aggregate.uptime?.endsWith(' 2h 0m') && !('gpu' in labels.aggregate)},'initial values')
    const initial=await readLabels()
    const next={...fixture,at:fixture.at+1000,perAccount:{...fixture.perAccount,[ids[0]]:{state:'measured',cpu:3.5,memoryBytes:150*mib,lastActivityAt:fixture.at}},aggregate:{...fixture.aggregate,cpu:12.5,memoryBytes:456*mib,gpuCpu:0,gpuMemoryBytes:0,uptimeMs:7260000}}
    shell.send('idleproject:metrics',next)
    await until(async()=>{const labels=await readLabels();return matches(labels,ids[0],'3.5%','150 MB') && labels.aggregate.cpu?.endsWith(' 13%') && labels.aggregate.ram?.endsWith(' 456 MB') && labels.aggregate.gpu?.endsWith(' 0.0% 0 B') && labels.aggregate.uptime?.endsWith(' 2h 1m')},'changed account and aggregate')
    const changed=await readLabels()
    for (const id of ids.slice(1)) assert.deepEqual(changed.accounts[id],initial.accounts[id])
    shell.send('idleproject:metrics',{...next,at:next.at+1000,perAccount:{},aggregate:{...next.aggregate,gpuMemoryBytes:null}})
    await until(async()=>{const labels=await readLabels();return ids.every(id=>matches(labels,id,'N/A','N/A')) && !('gpu' in labels.aggregate)},'missing metrics and GPU')
    await dispatch({type:'account/stopFarm'})
    assert.equal(liveViews().size,0)
    await until(async()=>Object.keys((await readLabels()).accounts).length===0,'closed accounts remove metric labels')
    console.log('Renderer metric IPC verified: four accounts, changed labels, unrelated account labels, GPU availability, missing metrics and closed accounts')
    await writeFile(join(app.getPath('userData'),'performance-result.json'),JSON.stringify({schemaVersion:3,sessionCount:count,phases}))
  } finally {server.closeAllConnections();server.close()}
}
