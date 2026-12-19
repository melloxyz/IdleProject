import { app, type BrowserWindow } from 'electron'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { liveViews } from './views'
import { collectMetrics } from './metrics'
import { layoutPanels } from '@shared/layout'
import type { WorkspaceSnapshot } from '@shared/types'

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
const median = (values: number[]) => [...values].sort((a,b) => a-b)[Math.floor(values.length/2)]
export async function verifyPerformance(win: BrowserWindow): Promise<void> {
  const server = createServer((_req,res) => {
    res.writeHead(200, {'Content-Type':'text/html'})
    res.end('<!doctype html><title>Idle fixture</title><div id="tick"></div><script>window.ticks=0;setInterval(()=>{window.ticks++;document.getElementById("tick").textContent=String(window.ticks)},100)</script>')
  })
  try {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const address=server.address()
    if (!address || typeof address==='string') throw new Error('No benchmark fixture')
    const url='http://127.0.0.1:'+address.port+'/'
    const contents=win.webContents
    for(let i=0;i<100 && (contents.isLoadingMainFrame() || !contents.getURL());i++) await wait(100)
    const run=(expression:string)=>contents.executeJavaScript(expression)
    const dispatch=(action:unknown)=>run('window.idleproject.dispatch('+JSON.stringify(action)+')') as Promise<WorkspaceSnapshot>
    const state=await dispatch({type:'tab/create',name:'Benchmark',baseUrl:url})
    const tabId=state.tabs[0].id
    const results=[]
    for(const count of [1,2,4,8]) {
      while(liveViews().size<count){
        const next=await dispatch({type:'account/create',tabId})
        const id=next.tabs[0].accountOrder.at(-1)!
        await dispatch({type:'account/setStatus',id,status:'running'})
      }
      for(let i=0;i<100 && [...liveViews().values()].some(v=>v.view.webContents.isLoadingMainFrame() || v.view.webContents.getURL()!==url);i++) await wait(100)
      const items=[...liveViews().values()]
      if(items.length!==count || items.some(v=>v.view.webContents.getURL()!==url)){
        console.error('Synthetic benchmark readiness',JSON.stringify({expected:count,actual:items.length,views:items.map(v=>({loading:v.view.webContents.isLoadingMainFrame(),expectedUrl:v.view.webContents.getURL()===url,crashed:v.view.webContents.isCrashed(),visible:v.visible}))}))
        throw new Error('Fixture did not load')
      }
      const current=await run('window.idleproject.getState()') as WorkspaceSnapshot
      const stage={x:250,y:100,width:1000,height:650}
      const report={stage,overlayOpen:false,chromeEditable:false,panels:layoutPanels(stage,current.tabs[0],current.accounts)}
      const counters={visible:0,bounds:0,attach:0,mute:0,zoom:0}
      const undo: Array<()=>void>=[]
      function track<T extends object,K extends keyof T>(obj:T,key:K,counter:keyof typeof counters) {
        const original=obj[key] as (...args:unknown[])=>unknown
        obj[key]=function(this:T,...args:unknown[]){counters[counter]++;return original.apply(this,args)} as T[K]
        undo.push(()=>{obj[key]=original as T[K]})
      }
      track(win.contentView,'addChildView','attach')
      for(const item of items){
        track(item.view,'setVisible','visible')
        track(item.view,'setBounds','bounds')
        track(item.view.webContents,'setAudioMuted','mute')
        track(item.view.webContents,'setZoomFactor','zoom')
      }
      try {
        await run('window.idleproject.reportStage('+JSON.stringify(report)+')')
        await wait(800)
        const startTicks=await Promise.all(items.map(item=>item.view.webContents.executeJavaScript('window.ticks')))
        const samples=[]
        collectMetrics(liveViews(),{accounts:current.accounts,shell:contents})
        for(let i=0;i<4;i++){
          // Repeated stage notifications + no-op activation of the already active account.
          await run('for(let i=0;i<20;i++)window.idleproject.reportStage('+JSON.stringify(report)+')')
          const latest=await run('window.idleproject.getState()') as WorkspaceSnapshot
          for(let j=0;j<10;j++) await dispatch({type:'account/activate',id:latest.tabs[0].activeAccountId})
          await wait(1000)
          const payload=collectMetrics(liveViews(),{accounts:current.accounts,shell:contents})
          // Supplemental hosted evidence only: no extra sampling or changed acceptance.
          console.log('NATIVE_CAPABILITIES '+JSON.stringify({
            count,index:i,state:payload.measurement.state,coverage:payload.measurement.coverage,
            capabilities:payload.measurement.capabilities,systemMemory:payload.measurement.systemMemory,
            aggregate:payload.aggregate,privateRows:payload.measurement.processes.filter(row=>row.privateBytes!==null).length,
            gpuRows:payload.measurement.processes.filter(row=>row.type==='GPU').length
          }))
          if(!payload.measurement.coverage.cpuComplete || payload.aggregate.cpu===null || payload.aggregate.memoryBytes===null)throw Error('Incomplete benchmark process sample')
          samples.push({...payload.aggregate,cpu:payload.aggregate.cpu,memoryBytes:payload.aggregate.memoryBytes})
        }
        const endTicks=await Promise.all(items.map(item=>item.view.webContents.executeJavaScript('window.ticks')))
        const delta=endTicks.map((v,i)=>v-startTicks[i])
        if(delta.some(v=>v<20))throw new Error('Background fixture stalled')
        // Measure hidden-window timer continuity too, without touching real game accounts.
        win.hide()
        const hiddenStart=await Promise.all(items.map(item=>item.view.webContents.executeJavaScript('window.ticks')))
        await wait(1200)
        const hiddenEnd=await Promise.all(items.map(item=>item.view.webContents.executeJavaScript('window.ticks')))
        const hiddenTicks=Math.min(...hiddenEnd.map((v,i)=>v-hiddenStart[i]))
        if(hiddenTicks<5)throw new Error('Hidden fixture stalled')
        const row={count,cpu:median(samples.map(s=>s.cpu)),workingSetMiB:median(samples.map(s=>s.memoryBytes))/1048576,gpuProcessCpu:median(samples.map(s=>s.gpuCpu??0)),gpuProcessWorkingSetMiB:median(samples.map(s=>s.gpuMemoryBytes??0))/1048576,minTicks:Math.min(...delta),hiddenTicks,nativeCalls:counters}
        results.push(row)
        console.log('PERF '+JSON.stringify(row))
      } finally {undo.reverse().forEach(fn=>fn())}
    }
    await dispatch({type:'account/stopFarm'})
    await writeFile(join(app.getPath('userData'),'performance-result.json'),JSON.stringify(results,null,2))
  } finally {server.closeAllConnections();server.close()}
}
