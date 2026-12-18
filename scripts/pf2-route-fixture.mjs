import { app, ipcMain } from 'electron'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { liveViews } from '../src/main/views'
import { metricPayloadBytes } from '../src/shared/metricsAccounting'
import { validateStartupWindow } from './pf2-startup-window.mjs'

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function until(fn,label,limit=100){
  for(let i=0;i<limit;i++){if(await fn())return;await wait(100)}
  throw Error('PF2 route timeout: '+label)
}

// Test-only: observe actual scheduler reads and sends. No independent CPU sample.
export async function verifyPerformance(win){
  assert.equal(process.env.IDLEPROJECT_VERIFY_RESULT,'1')
  assert.equal(process.env.IDLEPROJECT_VERIFY_PF2_ROUTE,'1')
  assert.ok(process.env.IDLEPROJECT_VERIFY_PROFILE)
  // Keep the synthetic window out of the taskbar during desktop use.
  // Native visibility, minimize/restore and all sampling checks remain active.
  if(process.platform==='win32')win.setSkipTaskbar(true)
  const shell=win.webContents
  const run=js=>shell.executeJavaScript(js)
  const dispatch=action=>run('window.idleproject.dispatch('+JSON.stringify(action)+')')
  let requests=0, reads=0, stageReports=0, invalidations=0, nativeRows
  const samples=[], errors=[], stageEvents=[]
  // Diagnostic only: observe process identities and native termination events
  // without adding an OS read, a timer or altering strict measurement gates.
  let lastGpuKeys=[], activeRoute='startup', lastRouteAt=performance.now()
  const onChildGone=(_event,details)=>{
    console.log('PF2_CHILD_GONE '+JSON.stringify({at:performance.now(),route:activeRoute,type:details.type,reason:details.reason,exitCode:details.exitCode}))
  }
  app.on('child-process-gone',onChildGone)
  const events=[]
  const observers=['hide','show','minimize','restore'].map(name=>{
    const observe=()=>{
      events.push({name,at:performance.now(),sequence:samples.at(-1)?.sequence})
      if(events.length>12)events.shift()
    }
    win.on(name,observe)
    return ()=>win.removeListener(name,observe)
  })
  const originalRead=app.getAppMetrics, originalSend=shell.send
  app.getAppMetrics=function(){reads++;nativeRows=originalRead.call(app);return nativeRows}
  shell.send=function(channel,...args){
    if(channel==='idleproject:metrics'&&args[0]===null)invalidations++
    else if(channel==='idleproject:metrics'){
      try{
        const p=args[0]
        assert.ok(nativeRows && nativeRows.length>0,'missing native rows')
        const gpuRows=nativeRows.filter(r=>r.type==='GPU').map(r=>({pid:r.pid,creationTime:r.creationTime,cpu:r.cpu.percentCPUUsage,workingSetKiB:r.memory.workingSetSize,privateKiB:r.memory.privateBytes??null}))
        const gpuKeys=gpuRows.map(r=>r.pid+':'+r.creationTime).sort()
        if(gpuKeys.join('|')!==lastGpuKeys.join('|')){
          console.log('PF2_GPU_IDENTITIES '+JSON.stringify({sequence:p.sequence,at:p.monotonicMs,route:activeRoute,routeAgeMs:performance.now()-lastRouteAt,previous:lastGpuKeys,current:gpuRows,cpuComplete:p.measurement.coverage.cpuComplete,processComplete:p.measurement.coverage.processComplete,gpuCapability:p.measurement.capabilities.gpuProcess,visible:win.isVisible(),minimized:win.isMinimized()}))
          lastGpuKeys=gpuKeys
        }
        // Rejected/duplicate native rows are deliberately excluded by PF1.
        // A complete sample must equal the raw sum; incomplete samples remain
        // explicit and are still forbidden in the steady measurement interval.
        if(p.measurement.coverage.processComplete){
          assert.equal(p.aggregate.memoryBytes,nativeRows.reduce((s,r)=>s+r.memory.workingSetSize*1024,0),'native RAM sum')
        }else{
          console.error('PF2_INCOMPLETE_NATIVE '+JSON.stringify({sequence:p.sequence,coverage:p.measurement.coverage,raw:nativeRows.map(r=>({pid:r.pid,type:r.type,creationTime:r.creationTime,cpu:r.cpu.percentCPUUsage,workingSetKiB:r.memory.workingSetSize}))}))
          if(!p.measurement.truncated){
            const accepted=p.measurement.processes
            assert.equal(p.aggregate.memoryBytes,accepted.length?accepted.reduce((s,r)=>s+(r.memoryBytes??0),0):null,'accepted process RAM sum')
          }
        }
        if(p.measurement.coverage.cpuComplete)assert.ok(Math.abs(p.aggregate.cpu-nativeRows.reduce((s,r)=>s+r.cpu.percentCPUUsage,0))<1e-8,'native CPU sum')
        assert.ok(p.history.length<=120 && metricPayloadBytes(p)<=128*1024,'bounded payload/history')
        samples.push({sequence:p.sequence,monotonicMs:p.monotonicMs,cpu:p.measurement.coverage.cpuComplete?p.aggregate.cpu:null,workingSetMiB:p.measurement.coverage.processComplete?p.aggregate.memoryBytes/1048576:null,gap:p.measurement.gap,coverage:p.measurement.coverage,state:p.measurement.state,history:p.history.length,bytes:metricPayloadBytes(p),processes:nativeRows.map(r=>({type:r.type,pid:r.pid,creationTime:r.creationTime,cpu:r.cpu.percentCPUUsage,workingSetKiB:r.memory.workingSetSize,privateKiB:r.memory.privateBytes??null})),systemMemory:p.measurement.systemMemory})
      }catch(error){errors.push(String(error))}
      nativeRows=undefined
    }
    return originalSend.call(this,channel,...args)
  }
  const onStage=(event,report)=>{
    if(event.sender!==shell)return
    stageReports++
    stageEvents.push({at:performance.now(),stage:report?.stage,overlayOpen:report?.overlayOpen,panelCount:report?.panels?.length,sequence:samples.at(-1)?.sequence})
    if(stageEvents.length>32)stageEvents.shift()
  }
  ipcMain.on('idleproject:reportStage',onStage)
  const server=createServer((_req,res)=>{
    requests++
    res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'})
    res.end('<!doctype html><title>PF2 fixture</title><script>window.ticks=0;setInterval(()=>window.ticks++,100)</script>')
  })
  const results=[]
  const ticks=items=>Promise.all(items.map(([,v])=>v.view.webContents.executeJavaScript('window.ticks')))
  const show=async()=>{win.restore();win.showInactive();await until(()=>win.isVisible()&&!win.isMinimized(),'visible window')}
  const route=async name=>{
    activeRoute=name;lastRouteAt=performance.now()
    await until(()=>run(name==='game'?'(()=>{const b=[...document.querySelectorAll("header button.chrome-tab-label")].find(e=>e.textContent.trim()==="PF2 fixture");if(!b)return false;b.click();return true})()':'(()=>{const b=document.querySelector("[data-app-page='+name+']");if(!b)return false;b.click();return true})()'),'route button '+name)
    await until(()=>run(name==='game'?'!document.querySelector("#games-hub,[data-testid=performance-page]")':name==='catalog'?'!!document.querySelector("#games-hub")':name==='mods'?'!!document.querySelector("[data-testid=mods-page]")':'!!document.querySelector("[data-testid=performance-page]")'),'route '+name)
  }
  try{
    server.listen(0,'127.0.0.1');await once(server,'listening')
    const address=server.address();assert.ok(address&&typeof address!=='string')
    const url='http://127.0.0.1:'+address.port+'/'
    await show()
    await until(()=>run('!!document.querySelector("[data-app-page=catalog]")'),'shell hydrated')
    const candidate=await run('!!document.querySelector("[data-app-page=performance]")')
    const created=await dispatch({type:'tab/create',name:'PF2 fixture',baseUrl:url})
    const tabId=created.tabs[0].id
    // Diagnostic only: compare the first activation and repeat activation of
    // dashboard vs another app-owned route; retain all transition samples.
    const cold=process.env.IDLEPROJECT_VERIFY_PF2_COLD
    if(cold){
      assert.ok(['performance-first','mods-first'].includes(cold),'cold probe order')
      const residentProbe=process.env.IDLEPROJECT_VERIFY_PF2_RESIDENT_PROBE
      if(residentProbe)assert.equal(process.platform,'win32','resident probe requires Windows')
      const target=candidate?'performance':'mods'
      const order=cold==='performance-first'?['game','catalog',target,'catalog','mods','catalog',target]:['game','catalog','mods','catalog',target,'catalog',target]
      for(const [index,name] of order.entries()){
        const start=samples.length, beforeRead=reads, beforeRequests=requests
        await route(name)
        const mounted=samples.length
        await until(()=>samples.length>=mounted+8,'cold route samples '+name,180)
        const current=samples.slice(start),steady=samples.slice(mounted)
        assert.equal(errors.length,0,errors.join('; '))
        assert.equal(reads-beforeRead,current.length,'cold probe collection count')
        assert.equal(requests,beforeRequests,'cold probe game request')
        assert.equal(liveViews().size,0,'cold probe created a game session')
        assert.equal(steady.length,8)
        const heap=await run('(()=>{const m=performance.memory;return m?{usedBytes:m.usedJSHeapSize,totalBytes:m.totalJSHeapSize}:null})()')
        // Outside the measured eight-sample interval, use an external read-only
        // Windows page-residency probe on exactly the observed process identities.
        let resident=null
        if(residentProbe){
          const observed=steady.at(-1)
          const {stdout}=await promisify(execFile)(residentProbe,observed.processes.map(p=>String(p.pid)),{timeout:5000,windowsHide:true,maxBuffer:128*1024})
          const pages=JSON.parse(stdout)
          assert.equal(pages.length,observed.processes.length)
          for(const p of pages){
            const source=observed.processes.find(r=>r.pid===p.pid)
            assert.ok(source&&!p.error&&Math.abs(source.creationTime-p.creationTime)<5,'resident process identity')
            assert.equal(p.totalBytes,p.nonShareableBytes+p.shareableBytes,'resident partition sum')
            assert.ok(p.multipleShareBytes<=p.shareableBytes,'resident share count')
          }
          resident={sequence:observed.sequence,at:performance.now(),pages}
          console.log('PF2_RESIDENT '+JSON.stringify({index,name,...resident}))
        }
        const result={index,name,transitionSamples:mounted-start,samples:current,heap,resident}
        results.push(result)
        console.log('PF2_COLD '+JSON.stringify(result))
      }
      await writeFile(join(app.getPath('userData'),'performance-result.json'),JSON.stringify({schemaVersion:1,candidate,cold,results},null,2))
      return
    }
    const targeted=process.env.IDLEPROJECT_VERIFY_PF2_TARGET==='0,8'
    const counts=targeted?[0,8]:[0,1,2,4,8]
    const startupWindow=process.env.IDLEPROJECT_VERIFY_PF2_STARTUP_WINDOW==='1'
    if(startupWindow){
      // Preserve early native counter initialization separately. Never retry
      // statistically invalid samples or shift the start until they pass.
      await wait(6000)
      console.log('PF4_INITIAL_COUNTERS '+JSON.stringify(samples))
      assert.ok(samples.length>=4 && samples.slice(-2).every(s=>!s.gap && s.coverage.complete),
        'native counters did not stabilize in fixed startup window')
    }
    if(startupWindow)assert.ok(process.platform==='win32'&&!targeted,'startup window requires Windows full route matrix')
    let startup=null
    for(const count of counts){
      await show()
      await route('game')
      while(liveViews().size<count){
        const next=await dispatch({type:'account/create',tabId})
        const id=next.tabs.find(t=>t.id===tabId).accountOrder.at(-1)
        await dispatch({type:'account/setStatus',id,status:'running'})
      }
      await until(()=>liveViews().size===count&&[...liveViews().values()].every(v=>!v.view.webContents.isLoadingMainFrame()&&v.view.webContents.getURL()===url),'loaded sessions '+count)
      const items=[...liveViews()]
      assert.equal(new Set(items.map(([,v])=>v.view.webContents.session)).size,count)
      for(let i=0;i<items.length;i++)await items[i][1].view.webContents.executeJavaScript('localStorage.setItem("pf2-route-marker",'+JSON.stringify(String(i))+')')
      const check=async()=>{
        const snapshot=await run('window.idleproject.getState()')
        assert.equal(liveViews().size,count)
        for(let i=0;i<items.length;i++){
          const [id,item]=items[i]
          assert.equal(liveViews().get(id),item)
          assert.equal(snapshot.accounts[id].status,'running')
          assert.equal(item.view.webContents.getURL(),url)
          assert.equal(await item.view.webContents.executeJavaScript('localStorage.getItem("pf2-route-marker")'),String(i))
        }
      }
      if(startupWindow&&count===4){
        await route('game')
        await wait(2200)
        await until(()=>!stageEvents.length||performance.now()-stageEvents.at(-1).at>=1500,'startup geometry settled')
        await until(()=>samples.at(-1)?.coverage.cpuComplete&&samples.at(-1)?.coverage.accountComplete&&!samples.at(-1)?.gap,'startup initial complete sample')
        const before=await ticks(items)
        const start=samples.length,readStart=reads,stageStart=stageReports,requestStart=requests
        const started=performance.now()
        assert.ok(started<=113000,'startup observation began too late')
        await until(()=>samples.at(-1)?.monotonicMs>=135000,'startup observation window',1500)
        const current=samples.slice(start)
        console.log('PF2_STARTUP_RAW '+JSON.stringify(current))
        assert.equal(errors.length,0,errors.join('; '))
        assert.equal(reads-readStart,current.length,'startup one native read per emission')
        assert.equal(stageReports-stageStart,0,'startup geometry IPC')
        assert.equal(requests-requestStart,0,'startup game request')
        const coverage=validateStartupWindow(current)
        const elapsed=performance.now()-started,after=await ticks(items)
        const minTicks=Math.min(...after.map((v,i)=>v-before[i]))
        assert.ok(minTicks>=Math.floor(elapsed/1000*5),'startup game timers stalled')
        await check()
        startup={...coverage,elapsedMs:elapsed,minTicks,reads:current.length,emissions:current.length,stageReports:0,newGameRequests:0,samples:current}
        console.log('PF2_STARTUP_VALIDATED '+JSON.stringify(coverage))
      }
      for(const name of candidate?['game','catalog','performance']:['game','catalog']){
        await route(name)
        if(name!=='game')await until(()=>items.every(([,v])=>!v.view.getVisible()),'embedded views hidden '+name)
        if(name==='performance')await until(()=>run('!!document.querySelector("[data-performance-sample]")?.getAttribute("data-performance-sample")'),'dashboard real IPC')
        await wait(2200)
        // Exclude pending native mount/resize events from steady-state measurement,
        // but still fail on any report in the measured interval.
        await until(()=>!stageEvents.length||performance.now()-stageEvents.at(-1).at>=1500,'geometry settled '+count+' '+name)
        const before=await ticks(items)
        const start=samples.length, readStart=reads, stageStart=stageReports, requestStart=requests
        const started=performance.now()
        const expected=process.env.IDLEPROJECT_VERIFY_PF2_SUSTAINED==='1'&&count===4?120:4
        try {
          await until(()=>samples.length>=start+expected,'scheduler samples '+count+' '+name,(expected+10)*10)
        } catch(error) {
          console.error('ROUTE_SCHEDULER_TIMEOUT '+JSON.stringify({count,name,started,now:performance.now(),
            reads:reads-readStart,emissions:samples.length-start,invalidations,errors,events,
            visible:win.isVisible(),minimized:win.isMinimized(),crashed:shell.isCrashed(),
            last:samples.at(-1)?.monotonicMs}))
          throw error
        }
        const current=samples.slice(start)
        const elapsed=performance.now()-started
        assert.equal(errors.length,0,errors.join('; '))
        assert.equal(current.length,expected,'unexpected sample count')
        assert.equal(reads-readStart,expected,'one collection per emitted sample')
        if(stageReports!==stageStart)console.error('PF2_STAGE_DIAGNOSTIC '+JSON.stringify({count,phase:name,start:started,events:stageEvents}))
        assert.equal(stageReports-stageStart,0,'unexpected native geometry IPC in stable phase')
        assert.equal(requests-requestStart,0,'metrics caused game request')
        if(current.some(s=>s.cpu===null||s.workingSetMiB===null))console.error('PF2_COVERAGE_DIAGNOSTIC '+JSON.stringify({count,phase:name,samples:current,events,invalidations,previous:samples[start-1]?.monotonicMs,started}))
        assert.ok(current.every(s=>s.cpu!==null&&s.workingSetMiB!==null),'incomplete steady sample')
        assert.ok(current.slice(1).every((s,i)=>s.sequence===current[i].sequence+1&&s.monotonicMs-current[i].monotonicMs>=800&&s.monotonicMs-current[i].monotonicMs<=2500),'unexpected sample cadence')
        const after=await ticks(items)
        const minTicks=count?Math.min(...after.map((v,i)=>v-before[i])):null
        assert.ok(minTicks===null||minTicks>=Math.floor(elapsed/1000*5),'game timers stalled')
        assert.equal(await run('!!document.querySelector("[data-testid=performance-page]")'),name==='performance','dashboard mount scope')
        await check()
        results.push({count,phase:name,elapsedMs:elapsed,minTicks,reads:expected,emissions:expected,stageReports:0,newGameRequests:0,samples:current})
        console.log('PF2_ROUTE '+JSON.stringify(results.at(-1)))
      }
      for(const phase of ['hidden','minimized']){
        const beforeInvalidation=invalidations
        if(phase==='hidden')win.hide();else{await show();win.minimize()}
        await until(()=>phase==='hidden'?!win.isVisible()&&!win.isMinimized():win.isMinimized(),phase)
        await wait(150)
        const before=await ticks(items)
        const r=reads,s=samples.length,requestStart=requests,invalidated=invalidations
        await wait(2300)
        assert.equal(reads,r,phase+' unexpected native collection')
        assert.equal(samples.length,s,phase+' unexpected metrics emission')
        assert.equal(invalidations,invalidated,phase+' repeated lifecycle invalidation')
        assert.equal(invalidated-beforeInvalidation,candidate?1:0,phase+' transition invalidation count')
        assert.equal(requests,requestStart,phase+' game request')
        if(candidate){
          const visibility=await run('({documentVisibility:document.visibilityState,dashboard:document.querySelector("[data-testid=performance-page]")?.dataset.performanceState})')
          console.log('PF2_VISIBILITY '+JSON.stringify({count,phase,...visibility}))
          assert.equal(visibility.dashboard,'paused',phase+' dashboard state')
        }
        const after=await ticks(items)
        const minTicks=count?Math.min(...after.map((v,i)=>v-before[i])):null
        assert.ok(minTicks===null||minTicks>=10,phase+' game timer stalled')
        results.push({count,phase,minTicks,reads:0,emissions:0,invalidations:invalidated-beforeInvalidation,samples:[]})
        await check()
        const resume=samples.length
        await show()
        await until(()=>samples.length>=resume+2,'resume samples')
        assert.ok(samples.slice(resume).some(s=>s.gap),'missing pause/resume history gap')
      }
    }
    await route('game')
    await dispatch({type:'account/stopFarm'})
    assert.equal(liveViews().size,0)
    await writeFile(join(app.getPath('userData'),'performance-result.json'),JSON.stringify({schemaVersion:1,candidate,targeted,results,startup},null,2))
  }finally{
    for(const dispose of observers)dispose()
    app.getAppMetrics=originalRead
    shell.send=originalSend
    ipcMain.removeListener('idleproject:reportStage',onStage)
    app.removeListener('child-process-gone',onChildGone)
    server.closeAllConnections();server.close()
  }
}
