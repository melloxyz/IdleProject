import { app } from 'electron'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { liveViews } from '../src/main/views'
import { collectMetrics } from '../src/main/metrics'
import { layoutPanels } from '../src/shared/layout'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

// Capture exactly the native rows consumed by the collector, not a second CPU
// sample (which would reset Electron's CPU accounting interval).
function captureSample(views, options) {
  const original = app.getAppMetrics
  let rows, calls=0
  app.getAppMetrics=function () {
    calls++
    const native=original.call(app)
    rows=native.map(r=>({pid:r.pid,creationTime:r.creationTime,type:r.type,cpu:r.cpu.percentCPUUsage,workingSetKiB:r.memory.workingSetSize,privateKiB:r.memory.privateBytes??null}))
    return native
  }
  let payload
  try { payload=collectMetrics(views,options) } finally { app.getAppMetrics=original }
  assert.equal(calls,1,'collector must consume one native sample')
  assert.ok(rows.length>0)
  assert.equal(new Set(rows.map(r=>r.pid)).size,rows.length,'duplicate native PID')
  assert.equal(payload.aggregate.memoryBytes,rows.reduce((sum,r)=>sum+r.workingSetKiB*1024,0),'working set differs from native source')
  assert.ok(Math.abs(payload.aggregate.cpu-rows.reduce((sum,r)=>sum+r.cpu,0))<1e-8,'CPU differs from native source')
  const system=process.getSystemMemoryInfo()
  return {payload,rows,system:{totalKiB:system.total,freeKiB:system.free,availableKiB:system.available??null}}
}

// Test-only workload, never included by the normal build configuration.
export async function verifyPerformance(win) {
  assert.equal(process.env.IDLEPROJECT_VERIFY_RESULT, '1')
  assert.ok(process.env.IDLEPROJECT_VERIFY_PROFILE)
  const server = createServer((_req, res) => {
    res.writeHead(200, {'Content-Type':'text/html', 'Cache-Control':'no-store'})
    res.end('<!doctype html><title>PF1 fixture</title><script>window.ticks=0;setInterval(()=>window.ticks++,100)</script>')
  })
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const url = 'http://127.0.0.1:' + address.port + '/'
    const shell = win.webContents
    for (let i=0;i<100 && (shell.isLoadingMainFrame() || !shell.getURL());i++) await wait(100)
    const run = js => shell.executeJavaScript(js)
    const dispatch = action => run('window.idleproject.dispatch('+JSON.stringify(action)+')')
    const state = await dispatch({type:'tab/create',name:'PF1 fixture',baseUrl:url})
    const tabId = state.tabs[0].id
    const results = []
    for (const count of [0,1,2,4,8]) {
      win.restore()
      win.showInactive()
      while (liveViews().size < count) {
        const next = await dispatch({type:'account/create',tabId})
        const id = next.tabs[0].accountOrder.at(-1)
        await dispatch({type:'account/setStatus',id,status:'running'})
      }
      for (let i=0;i<100 && [...liveViews().values()].some(v=>v.view.webContents.isLoadingMainFrame() || v.view.webContents.getURL()!==url);i++) await wait(100)
      const items = [...liveViews().values()]
      assert.equal(items.length,count)
      assert.equal(new Set(items.map(v=>v.view.webContents.session)).size,count)
      assert.ok(items.every(v=>v.view.webContents.getURL()===url && !v.view.webContents.isCrashed()))
      const current = await run('window.idleproject.getState()')
      const stage = {x:250,y:100,width:1000,height:650}
      const report = {stage,overlayOpen:false,chromeEditable:false,panels:layoutPanels(stage,current.tabs[0],current.accounts)}
      await run('window.idleproject.reportStage('+JSON.stringify(report)+')')
      const ticks = () => Promise.all(items.map(v=>v.view.webContents.executeJavaScript('window.ticks')))
      for (const phase of ['visible','hidden','minimized']) {
        if (phase==='visible') { win.restore(); win.showInactive() }
        else if (phase==='hidden') win.hide()
        else { win.showInactive(); win.minimize() }
        await wait(1000)
        const check = () => {
          if(phase==='visible') assert.ok(win.isVisible() && !win.isMinimized())
          else if(phase==='hidden') assert.ok(!win.isVisible() && !win.isMinimized())
          else assert.ok(win.isMinimized())
        }
        check()
        const before = await ticks()
        collectMetrics(liveViews(), {accounts:current.accounts,shell})
        const samples = []
        for(let i=0;i<3;i++){
          await wait(1000)
          check()
          const {payload,rows,system} = captureSample(liveViews(), {accounts:current.accounts,shell})
          assert.notEqual(payload.measurement?.coverage.cpuComplete,false)
          assert.ok(Number.isFinite(payload.aggregate.cpu) && payload.aggregate.cpu >= 0)
          assert.ok(Number.isFinite(payload.aggregate.memoryBytes) && payload.aggregate.memoryBytes >= 0)
          samples.push({cpu:payload.aggregate.cpu,workingSetMiB:payload.aggregate.memoryBytes/1048576,rows,system})
        }
        const after = await ticks()
        const minTicks = count ? Math.min(...after.map((v,i)=>v-before[i])) : null
        assert.ok(minTicks===null || minTicks>=15)
        const row = {count,phase,minTicks,samples}
        results.push(row)
        console.log('PF1_LIFECYCLE '+JSON.stringify(row))
      }
    }
    await dispatch({type:'account/stopFarm'})
    await writeFile(join(app.getPath('userData'),'performance-result.json'),JSON.stringify({schemaVersion:2,results},null,2))
  } finally { server.closeAllConnections(); server.close() }
}
