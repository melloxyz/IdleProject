import { app } from 'electron'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { liveViews } from '../src/main/views'
import { collectMetrics } from '../src/main/metrics'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const count = 4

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
      assert.equal(win.isVisible(),name === 'visible')
      await checkAccounts()
      const before = await ticks()
      collectMetrics(liveViews(),{accounts:current.accounts,shell}) // prime Electron CPU counters
      const started = performance.now(), samples = []
      let metricsMessagesSent = 0
      for (let i=0;i<120;i++) {
        const scheduled = performance.now()
        await wait(1000)
        const delayMs = Math.max(0,performance.now()-scheduled-1000)
        assert.equal(win.isVisible(),name === 'visible')
        const payload = collectMetrics(liveViews(),{accounts:current.accounts,shell})
        try {
          assert.ok(payload.measurement.coverage.cpuComplete && payload.aggregate.cpu!==null && payload.aggregate.memoryBytes!==null,'Incomplete benchmark process sample')
        } catch (error) {
          try {
            const history = payload.history.slice(-3)
            console.error('UP3_DIAG_FIXTURE '+JSON.stringify({
              phase:name, sample:i+1, delayMs, elapsedMs:performance.now()-started,
              sequence:payload.sequence,
              monotonicDeltaMs:history.length>1 ? history.at(-1).monotonicMs-history.at(-2).monotonicMs : null,
              coverage:payload.measurement.coverage, gap:payload.measurement.gap, state:payload.measurement.state,
              cpuMissing:payload.aggregate.cpu===null, ramMissing:payload.aggregate.memoryBytes===null,
              detailCounts:payload.measurement.detailCounts, truncated:payload.measurement.truncated,
              processClasses:payload.measurement.processes.map(p=>({
                type:p.type,bucket:p.bucket,cpuMissing:p.cpu===null,ramMissing:p.memoryBytes===null
              })),
              recentHistory:history.map(p=>({
                sequence:p.sequence,gap:p.gap,cpuComplete:p.cpuComplete,processComplete:p.processComplete,
                cpuMissing:p.cpu===null,ramMissing:p.memoryBytes===null
              }))
            }))
          } catch {
            // Preserve the original assertion even if diagnostic serialization fails.
          }
          throw error
        }
        // Verification startup bypasses the normal scheduler. Exercise its
        // same metrics IPC only in the visible phase; hidden sampling is test instrumentation.
        if (name === 'visible') {
          shell.send('idleproject:metrics',payload)
          metricsMessagesSent++
        }
        const ipcStart = performance.now()
        const snapshot = await run('window.idleproject.getState()')
        const ipcMs = performance.now()-ipcStart
        assert.ok(items.every(([id])=>snapshot.accounts[id]?.status==='running'))
        samples.push({cpu:payload.aggregate.cpu,workingSetMiB:payload.aggregate.memoryBytes/1048576,ipcMs,delayMs})
      }
      const after = await ticks()
      const elapsedMs = performance.now()-started
      await checkAccounts()
      phases.push({name,elapsedMs,minTicks:Math.min(...after.map((v,i)=>v-before[i])),metricsMessagesSent,samples})
      console.log('Sustained fixture completed: '+name+'; 120 samples')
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
    await writeFile(join(app.getPath('userData'),'performance-result.json'),JSON.stringify({schemaVersion:1,sessionCount:count,phases}))
  } finally {server.closeAllConnections();server.close()}
}
