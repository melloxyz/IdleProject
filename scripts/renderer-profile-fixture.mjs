import { app } from 'electron'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { liveViews } from '../src/main/views'

const wait = ms => new Promise(resolve=>setTimeout(resolve,ms))
const count=4, sampleCount=40
const fields=['rows','footer','accountLabels','aggregateLabels','received']
export async function verifyPerformance(win) {
  const variant=process.env.IDLEPROJECT_RENDERER_PROFILE_VARIANT
  if(process.env.IDLEPROJECT_VERIFY_RESULT!=='1'||process.env.IDLEPROJECT_VERIFY_RENDERER_PROFILE!=='1'||!process.env.IDLEPROJECT_VERIFY_PROFILE||!['before','after'].includes(variant))throw Error('Isolated renderer profiling required')
  const server=createServer((_req,res)=>{
    res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'})
    res.end('<!doctype html><title>Profile fixture</title><script>window.ticks=0;setInterval(()=>window.ticks++,100)</script>')
  })
  try {
    server.listen(0,'127.0.0.1');await once(server,'listening')
    const address=server.address();assert.ok(address&&typeof address!=='string')
    const url='http://127.0.0.1:'+address.port+'/'
    const shell=win.webContents
    const run=js=>shell.executeJavaScript(js)
    const dispatch=action=>run('window.idleproject.dispatch('+JSON.stringify(action)+')')
    const until=async(fn,label)=>{for(let i=0;i<100;i++){if(await fn())return;await wait(100)}throw Error('Renderer profile timeout: '+label)}
    await until(()=>run('Boolean(window.idleproject&&globalThis.__idleProfile&&document.querySelector("footer"))'),'shell')
    const state=await dispatch({type:'tab/create',name:'Profile fixture',baseUrl:url})
    const tabId=state.tabs[0].id
    while(liveViews().size<count){
      const next=await dispatch({type:'account/create',tabId})
      await dispatch({type:'account/setStatus',id:next.tabs[0].accountOrder.at(-1),status:'running'})
    }
    const items=[...liveViews()]
    const ids=items.map(([id])=>id)
    assert.equal(new Set(items.map(([,v])=>v.view.webContents.session)).size,count)
    await until(()=>Promise.resolve(items.every(([,v])=>!v.view.webContents.isLoadingMainFrame()&&v.view.webContents.getURL()===url)),'games loaded')
    win.showInactive()
    assert.ok(win.isVisible())
    const read=()=>run('({...globalThis.__idleProfile})')
    const settle=()=>run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
    const mib=1048576
    const payload=(i,changing)=>({
      at:1000*i,perAccount:Object.fromEntries(ids.map((id,n)=>[id,{state:'measured',cpu:changing?1+(i%2)+n:1+n,memoryBytes:(100+n)*mib,lastActivityAt:i}])),
      aggregate:{cpu:changing?10+(i%2):10,memoryBytes:406*mib,gpuCpu:null,gpuMemoryBytes:null,fps:null,uptimeMs:7200000+i}
    })
    const send=async p=>{
      const before=(await read()).received
      shell.send('idleproject:metrics',p)
      await until(async()=>(await read()).received===before+1,'metrics received')
      await settle()
    }
    await send(payload(0,false));await wait(1000);await settle()
    const phases=[]
    for(const name of ['unchanged-labels','changing-labels']){
      const changing=name==='changing-labels'
      await send(payload(0,changing));await settle()
      const start=await read()
      const ticks=await Promise.all(items.map(([,v])=>v.view.webContents.executeJavaScript('window.ticks')))
      const t0=performance.now()
      for(let i=1;i<=sampleCount;i++){await send(payload(i,changing));await wait(100)}
      await settle()
      const end=await read()
      const counts=Object.fromEntries(fields.map(key=>[key,end[key]-start[key]]))
      assert.equal(counts.received,sampleCount)
      const after=await Promise.all(items.map(([,v])=>v.view.webContents.executeJavaScript('window.ticks')))
      const minTicks=Math.min(...after.map((v,i)=>v-ticks[i]))
      assert.ok(minTicks>=20,'Game timers did not advance')
      const snapshot=await run('window.idleproject.getState()')
      assert.ok(ids.every(id=>snapshot.accounts[id]?.status==='running'&&liveViews().has(id)))
      phases.push({name,elapsedMs:performance.now()-t0,minTicks,counts})
    }
    await dispatch({type:'account/stopFarm'});assert.equal(liveViews().size,0)
    await writeFile(join(app.getPath('userData'),'performance-result.json'),JSON.stringify({schemaVersion:1,variant,sessionCount:count,sampleCount,phases}))
  }finally{server.closeAllConnections();server.close()}
}
