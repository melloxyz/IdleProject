import { app } from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { liveViews } from '../src/main/views'
import { collectMetrics } from '../src/main/metrics'
import { liveText } from '../src/shared/extensions/liveText'
import { createCompanionControls } from './companion-sustained-controls.mjs'

const wait=ms=>new Promise(r=>setTimeout(r,ms))
export async function measureCompanionSustained({win,run,state,until,pcClick,openCompanion,createCompanion,pcA,pcB,pcTab,pcUrl,secondContents,liveCommand}){
  if(process.env.IDLEPROJECT_VERIFY_RESULT!=='1'||process.env.IDLEPROJECT_VERIFY_COMPANION_SUSTAINED!=='1'||!process.env.IDLEPROJECT_VERIFY_PROFILE)throw Error('Isolated Companion verification required')
  const dispatch=action=>run('window.idleproject.dispatch('+JSON.stringify(action)+')')
  await dispatch({type:'account/setStatus',id:pcA.id,status:'running'})
  const pcC=await createCompanion('Companion C'),pcD=await createCompanion('Companion D')
  const ids=[pcA.id,pcB.id,pcC.id,pcD.id]
  await dispatch({type:'account/activate',id:pcB.id})
  await until(async()=>ids.every(id=>liveViews().get(id)?.view.webContents.getURL()===pcUrl&&!liveViews().get(id)?.view.webContents.isLoadingMainFrame()),'four fixture views')
  const items=ids.map(id=>liveViews().get(id))
  assert.equal(liveViews().size,4)
  assert.equal(new Set(items.map(v=>v.view.webContents.session)).size,4)
  for(let i=0;i<items.length;i++){
    const wc=items[i].view.webContents
    assert.equal(await wc.executeJavaScript('localStorage.getItem("pc7-companion-marker")'),null)
    await wc.executeJavaScript('localStorage.setItem("pc7-companion-marker",'+JSON.stringify(String(i))+');window.pc7Ticks=0;setInterval(()=>window.pc7Ticks++,100);true')
  }
  const ticks=()=>Promise.all(items.map(v=>v.view.webContents.executeJavaScript('window.pc7Ticks')))
  const counters=()=>secondContents.executeJavaScript('({inventory:Number(document.body.dataset.autoScans),market:Number(document.body.dataset.marketOpens),history:Number(document.body.dataset.historyOpens),safe:document.body.dataset.autoItems==="0"&&document.body.dataset.autoForbidden==="0"&&document.body.dataset.economicClicks==="0",restored:document.querySelector("#modal").hidden&&!document.querySelector(".cm-folha")})')
  const checkAccounts=async()=>{
    const snapshot=await state()
    assert.equal(snapshot.activeTabId,pcTab)
    assert.equal(liveViews().size,4)
    for(let i=0;i<ids.length;i++){
      assert.equal(snapshot.accounts[ids[i]]?.status,'running')
      assert.equal(liveViews().get(ids[i]),items[i])
      const wc=items[i].view.webContents
      assert.ok(!wc.isDestroyed()&&!wc.isCrashed())
      assert.equal(await wc.executeJavaScript('localStorage.getItem("pc7-companion-marker")'),String(i))
    }
  }
  const locale=(await state()).locale
  const controls=createCompanionControls({run,until,pcClick,liveCommand,pauseLabel:liveText(locale,'pause'),resumeLabel:liveText(locale,'resume')})
  const metricOptions={accounts:(await state()).accounts,shell:win.webContents}
  const phases=[]
  for(const name of ['closed','default-5000','fast-1000']){
    if(name==='default-5000'){
      await openCompanion('Companion B')
      await until(()=>run('!!document.querySelector("[data-companion-action=pause]")'),'saved consent active')
      await controls.configureInterval(5000)
      await run('document.querySelector("[data-companion-section=market]").click()')
    }
    if(name==='fast-1000')await controls.configureInterval(1000)
    await wait(1500)
    await checkAccounts()
    const initial=await counters()
    assert.ok(initial.safe)
    const before=await ticks()
    const reads=[]
    globalThis.__companionSustained=reads
    collectMetrics(liveViews(),metricOptions)
    const start=performance.now(),samples=[]
    try{
      for(let i=0;i<125;i++){
        await wait(1000)
        const payload=collectMetrics(liveViews(),metricOptions)
        const { measurement, aggregate } = payload
        if (measurement.coverage.cpuComplete === false || aggregate.cpu === null || aggregate.memoryBytes === null) {
          const diagnostic = {
            phase: name,
            sample: i + 1,
            state: measurement.state,
            gap: measurement.gap,
            coverage: measurement.coverage,
            missingCpuTypes: measurement.processes.filter(row => row.cpu === null).map(row => row.type),
            aggregateAvailable: { cpu: aggregate.cpu !== null, memory: aggregate.memoryBytes !== null }
          }
          assert.fail('Incomplete Companion measurement: ' + JSON.stringify(diagnostic))
        }
        win.webContents.send('idleproject:metrics',payload)
        const t0=performance.now()
        const snapshot=await state()
        const ipcMs=performance.now()-t0
        assert.ok(ids.every(id=>snapshot.accounts[id]?.status==='running'))
        samples.push({cpu:payload.aggregate.cpu,workingSetMiB:payload.aggregate.memoryBytes/1048576,ipcMs})
      }
    }finally{delete globalThis.__companionSustained}
    const elapsedMs=performance.now()-start
    const after=await ticks()
    if(name!=='closed'){
      await controls.setPolling(false)
    }
    const end=await counters()
    assert.ok(end.safe&&end.restored)
    await checkAccounts()
    phases.push({name,elapsedMs,minTicks:Math.min(...after.map((v,i)=>v-before[i])),samples,reads,inventoryOpens:end.inventory-initial.inventory,marketOpens:end.market-initial.market,historyOpens:end.history-initial.history})
    console.log('Companion sustained phase complete: '+name)
  }
  await pcClick('return')
  await until(()=>run('!document.querySelector("[data-testid=companion-panel]")'),'panel closed')
  assert.ok(!(await liveCommand('read')).authorized,'read lease survived close')
  const last=await counters()
  await wait(6000)
  assert.deepEqual(await counters(),last,'closed panel performed another scan')
  await writeFile(join(app.getPath('userData'),'companion-sustained.json'),JSON.stringify({schemaVersion:1,sessionCount:4,phases}))
}
