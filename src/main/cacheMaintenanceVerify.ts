import { app, BrowserWindow, dialog, type BaseWindow, type MessageBoxOptions, type WebContents } from 'electron'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { isSafeId } from '@shared/security'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { WorkspaceAction } from '@shared/workspace'
import type { WorkspaceSnapshot } from '@shared/types'
import type { CacheRow, CacheReview, CacheRun } from '@shared/cacheMaintenance'
import { liveViews, ownedIdleCacheSession } from './views'

function assert(value:unknown,message:string):asserts value { if(!value)throw Error('PF3 fixture: '+message) }
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))
async function until<T>(read:()=>T|undefined|null|false,label:string):Promise<T> {
  for(let i=0;i<100;i++){const value=read();if(value)return value;await sleep(50)}
  throw Error('PF3 fixture timeout: '+label)
}
const idb = "const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('pf3-fixture',1);r.onupgradeneeded=()=>r.result.createObjectStore('sentinel');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});"
async function seed(contents:WebContents,url:string,value:string):Promise<void> {
  try { await contents.session.cookies.set({url,name:'pf3_sid',value,httpOnly:true,path:'/',expirationDate:Date.now()/1000+3600}) }
  catch(error){throw Error('fixture cookie seed: '+String((error as {message?:unknown})?.message??error),{cause:error})}
  const result=await contents.executeJavaScript("(async()=>{let phase='localStorage';try{const value="+JSON.stringify(value)+";localStorage.setItem('pf3',value);phase='IndexedDB';"+idb+
    "await new Promise((resolve,reject)=>{const tx=db.transaction('sentinel','readwrite');tx.objectStore('sentinel').put(value,'key');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close();phase='CacheStorage';const cache=await caches.open('pf3-storage');await cache.put('/sentinel',new Response(value));return {ok:true};}catch(error){return {ok:false,phase,name:error?.name,message:error?.message}}})()")
  assert(result?.ok,'fixture storage seed: '+JSON.stringify(result))
}
async function sentinel(contents:WebContents,value:string):Promise<void> {
  const actual=await contents.executeJavaScript("(async()=>{"+idb+"const stored=await new Promise((resolve,reject)=>{const r=db.transaction('sentinel').objectStore('sentinel').get('key');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});db.close();const cache=await caches.open('pf3-storage');return [localStorage.getItem('pf3'),stored,await (await cache.match('/sentinel')).text(),await (await fetch('/auth',{cache:'no-store'})).text()]})()")
  assert(Array.isArray(actual)&&actual.length===4&&actual.every(v=>v===value),'auth or stored sentinel lost')
}
async function asset(contents:WebContents):Promise<void> {
  assert(await contents.executeJavaScript("fetch('/asset',{cache:'force-cache'}).then(r=>r.arrayBuffer()).then(b=>b.byteLength===524288)"),'cacheable payload')
}

export type CacheVerifyPhase = 'seed'|'check'
export function guardCacheVerify(profile:string|undefined,portable:boolean):string {
  const nonce=process.env.IDLEPROJECT_CACHE_VERIFY_NONCE
  if(!profile||portable||!nonce||!/^[a-f0-9]{32}$/.test(nonce))throw Error('Missing cache verification fixture')
  const resolved=realpathSync.native(profile),parent=dirname(resolved)
  if(basename(resolved)!=='p'||!/^ip-cv-[A-Za-z0-9]+$/.test(basename(parent))||
     relative(realpathSync.native(tmpdir()),dirname(parent))!==''||!lstatSync(profile).isDirectory())throw Error('Unsafe cache verification profile')
  const marker=join(parent,'cache-fixture.json'),stat=lstatSync(marker)
  if(!stat.isFile()||stat.size>1024)throw Error('Invalid cache verification marker')
  const fixture=JSON.parse(readFileSync(marker,'utf8'))
  if(fixture.nonce!==nonce||fixture.version!==app.getVersion())throw Error('Cache verification fixture mismatch')
  return nonce
}
async function shellReady(win:BrowserWindow):Promise<void>{
  for(let i=0;i<100;i++){
    if(await win.webContents.executeJavaScript('Boolean(window.idleproject && document.querySelector("#root")?.children.length)').catch(()=>false))return
    await sleep(100)
  }
  throw Error('PF3 fixture shell not ready')
}
/** Run only inside existing isolated native verification launcher. */
export async function verifyCacheMaintenance(win:BrowserWindow,nonce?:string):Promise<void> {
  const hits=new Map<string,number>()
  const payload=Buffer.alloc(524288,7)
  const server=createServer((req,res)=>{
    const sid=/pf3_sid=([AB])(?:;|$)/.exec(req.headers.cookie??'')?.[1]??'none'
    if(req.url==='/asset'){
      hits.set(sid,(hits.get(sid)??0)+1)
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':payload.length,'Cache-Control':'public,max-age=3600,immutable'})
      res.end(payload)
    }else if(req.url==='/worker.js'){
      res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});res.end('self.addEventListener("activate",()=>{})')
    }else if(req.url==='/auth'){
      res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'text/plain'});res.end(sid)
    }else{
      res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end('<!doctype html><title>PF3 isolated fixture</title>')
    }
  })
  const chrome=win.webContents
  const invoke=<T>(name:string,...args:unknown[]):Promise<T>=>chrome.executeJavaScript('window.idleproject.'+name+'('+args.map(arg=>JSON.stringify(arg)).join(',')+')')
  const dispatch=(action:WorkspaceAction)=>invoke<WorkspaceSnapshot>('dispatch',action)
  const original=dialog.showMessageBox
  let tabId:string|undefined, popup:BrowserWindow|undefined, retain=false, stage='shell'
  try {
    await shellReady(win)
    server.listen(0,'127.0.0.1');await once(server,'listening')
    const address=server.address();assert(address&&typeof address!=='string','server address')
    const url='http://127.0.0.1:'+address.port+'/'
    stage='create accounts'
    let snapshot=await dispatch({type:'tab/create',name:'PF3 fixture',baseUrl:url})
    tabId=snapshot.activeTabId??undefined;assert(tabId,'tab identity')
    snapshot=await dispatch({type:'account/create',tabId,name:'PF3 A'})
    const a=snapshot.tabs.find(t=>t.id===tabId)!.accountOrder[0]
    snapshot=await dispatch({type:'account/create',tabId,name:'PF3 B'})
    const b=snapshot.tabs.find(t=>t.id===tabId)!.accountOrder[1]
    const open=async(id:string)=>{
      await dispatch({type:'account/setStatus',id,status:'running'})
      return until(()=>{const contents=liveViews().get(id)?.view.webContents;return contents&&contents.getURL()===url&&!contents.isLoadingMainFrame()?contents:null},'open account')
    }
    const close=async(id:string)=>{
      await dispatch({type:'account/setStatus',id,status:'closed'})
      return until(()=>ownedIdleCacheSession(id),'closed idle session')
    }
    stage='open A and B'
    const gameA=await open(a),gameB=await open(b)
    const sessionA=gameA.session,sessionB=gameB.session
    stage='seed A'
    await seed(gameA,url,'A')
    stage='seed B'
    await seed(gameB,url,'B')
    stage='warm cache'
    await asset(gameA);await asset(gameA);await asset(gameB);await asset(gameB)
    assert(hits.get('A')===1&&hits.get('B')===1,'warm HTTP cache')
    stage='verify storage'
    await sentinel(gameA,'A');await sentinel(gameB,'B')
    stage='active account exclusion'
    assert((await invoke<CacheRow[]>('cacheInspect',[a,b])).every(row=>row.status==='active'),'running account allowed')
    assert(await invoke('cachePrepare',[b])===null,'running account review')
    // A detached popup is independently checked even when the account view closes.
    stage='popup exclusion'
    popup=new BrowserWindow({show:false,webPreferences:{session:sessionA,sandbox:true,nodeIntegration:false,contextIsolation:true}})
    await popup.loadURL(url)
    await dispatch({type:'account/setStatus',id:a,status:'closed'})
    assert((await invoke<CacheRow[]>('cacheInspect',[a]))[0].status==='unavailable','closed account with popup allowed')
    popup.destroy();popup=undefined
    await until(()=>ownedIdleCacheSession(a),'popup disposal')
    stage='measure closed cache'
    const measureStart=performance.now()
    const before=(await invoke<CacheRow[]>('cacheInspect',[a]))[0]
    const measureMs=performance.now()-measureStart
    assert(before.status==='measured'&&before.bytes!==null&&before.bytes>0,'nonzero cache measurement')
    stage='cancel review'
    let review=await invoke<CacheReview|null>('cachePrepare',[a]);assert(review,'review A')
    dialog.showMessageBox=async(...args:[MessageBoxOptions]|[BaseWindow,MessageBoxOptions])=>{const options=args.length===2?args[1]:args[0];assert(options.defaultId===0&&options.cancelId===0,'cancel not default');return {response:0,checkboxChecked:false}}
    assert((await invoke<CacheRun>('cacheExecute',review.token)).status==='canceled','confirmation cancellation')
    assert((await invoke<CacheRow[]>('cacheInspect',[a]))[0].bytes===before.bytes,'cancel changed cache')
    stage='stale review'
    review=await invoke<CacheReview|null>('cachePrepare',[a]);assert(review,'review before reopen')
    const reopened=await open(a);await asset(reopened);assert(hits.get('A')===1,'disk cache did not survive view reopen');await close(a)
    assert((await invoke<CacheRun>('cacheExecute',review.token)).status==='stale','stale lifecycle review accepted')
    stage='clear A'
    const neighborBefore=await sessionB.getCacheSize()
    review=await invoke<CacheReview|null>('cachePrepare',[a]);assert(review,'fresh review')
    dialog.showMessageBox=async(...args:[MessageBoxOptions]|[BaseWindow,MessageBoxOptions])=>{
      const options=args.length===2?args[1]:args[0]
      assert(options.defaultId===0&&options.cancelId===0&&options.detail?.includes('PF3 A')&&!options.detail.includes('PF3 B'),'review exact selection')
      return {response:1,checkboxChecked:false}
    }
    // Test-only hold in front of the real native clear to prove the main IPC lifecycle reservation.
    // No replacement game view, session wipe, or storage mutation may escape the lock.
    // Observe the unrelated live renderer and real shell IPC before, during and
    // immediately after a deliberately extended reservation, including native clear.
    await gameB.executeJavaScript('window.pf3Ticks=[];window.pf3TickTimer=setInterval(()=>window.pf3Ticks.push(performance.now()),100)')
    const tickSnapshot=():Promise<number[]>=>gameB.executeJavaScript('window.pf3Ticks.slice()')
    const sampleIPC=async(duration:number)=>{
      const started=performance.now(),samples:number[]=[]
      do {
        const at=performance.now()
        await invoke<WorkspaceSnapshot>('getState')
        samples.push(performance.now()-at)
        await sleep(40)
      }while(performance.now()-started<duration)
      return samples
    }
    const p95=(samples:number[])=>{
      assert(samples.length>=10,'insufficient IPC samples')
      const ordered=[...samples].sort((a,b)=>a-b)
      return ordered[Math.ceil(ordered.length*.95)-1]
    }
    const baselineIPC=await sampleIPC(1500)
    const baselineTicks=await tickSnapshot()
    assert(baselineTicks.length>=7,'neighbor idle tick baseline stalled')
    const originalClear=sessionA.clearCache
    let entered=false,release!:()=>void,clearNativeMs=0,nativeIpcMs=0
    const held=new Promise<void>(resolve=>{release=resolve})
    sessionA.clearCache=async()=>{
      entered=true
      await held
      const started=performance.now()
      const clearing=originalClear.call(sessionA).finally(()=>{clearNativeMs=performance.now()-started})
      const ipcStarted=performance.now()
      try{await Promise.all([clearing,invoke<WorkspaceSnapshot>('getState').then(()=>{nativeIpcMs=performance.now()-ipcStarted})])}
      finally{await clearing}
    }
    const executionStart=performance.now()
    const attempt=invoke<CacheRun>('cacheExecute',review.token)
    let result:CacheRun
    let duringIPC:Promise<number[]>|undefined
    try{
      await until(()=>entered,'native clear reservation')
      duringIPC=sampleIPC(1800)
      const rejected=(action:WorkspaceAction)=>dispatch(action).then(()=>false,()=>true)
      assert(await rejected({type:'account/setStatus',id:a,status:'running'}),'reserved account started')
      assert(await rejected({type:'account/delete',id:a}),'reserved account removed')
      assert(await rejected({type:'tab/delete',id:tabId,wipeAccounts:true}),'reserved tab removed')
      assert(await invoke('clearSession',a).then(()=>false,()=>true),'reserved account destructive session clear allowed')
      assert(liveViews().get(b)?.view.webContents===gameB,'unrelated active account replaced during reservation')
      await sleep(1500)
    }finally{
      release()
      try{result=await attempt}finally{sessionA.clearCache=originalClear}
    }
    const operationMs=performance.now()-executionStart
    assert(duringIPC,'maintenance IPC sampler did not start')
    const maintenanceIPC=await duringIPC
    const afterIPC=await sampleIPC(1500)
    const finalTicks=await tickSnapshot()
    const deltas=finalTicks.slice(1).map((value,i)=>value-finalTicks[i])
    const maxTickGapMs=Math.max(...deltas)
    assert(finalTicks.length-baselineTicks.length>=15&&maxTickGapMs<=500,'neighbor tick continuity stalled')
    const continuity={baselineTicks:baselineTicks.length,finalTicks:finalTicks.length,maxTickGapMs,
      baselineIpcP95Ms:p95(baselineIPC),maintenanceIpcP95Ms:p95(maintenanceIPC),afterIpcP95Ms:p95(afterIPC),
      nativeIpcMs,baselineIPC,maintenanceIPC,afterIPC,tickTimesMs:finalTicks}
    await gameB.executeJavaScript('clearInterval(window.pf3TickTimer)')
    assert(result.status==='finished'&&result.results.length===1,'operation did not finish')
    const row=result.results[0]
    assert(row.id===a&&row.status==='cleared'&&row.before!==null&&row.after!==null&&row.before>row.after,'target cache did not decrease')
    assert((await invoke<CacheRun>('cacheExecute',review.token)).status==='stale','review replay accepted')
    stage='neighbor preservation'
    assert(liveViews().get(b)?.view.webContents===gameB&&!gameB.isDestroyed(),'neighbor view replaced')
    assert(await sessionB.getCacheSize()===neighborBefore,'neighbor cache size changed')
    await asset(gameB);assert(hits.get('B')===1,'neighbor cache evicted')
    await sentinel(gameB,'B')
    stage='reopen A'
    const cleanA=await open(a);await sentinel(cleanA,'A');await asset(cleanA)
    assert(hits.get('A')===2,'target did not refetch after cleanup')
    await close(a);await close(b)
    stage='worker exclusion'
    snapshot=await dispatch({type:'account/create',tabId,name:'PF3 worker'})
    const workerId=snapshot.tabs.find(t=>t.id===tabId)!.accountOrder[2]
    const worker=await open(workerId)
    await worker.executeJavaScript("navigator.serviceWorker.register('/worker.js').then(()=>navigator.serviceWorker.ready).then(()=>true)")
    await dispatch({type:'account/setStatus',id:workerId,status:'closed'})
    assert((await invoke<CacheRow[]>('cacheInspect',[workerId]))[0].status==='unavailable','service worker account allowed')
    assert(await invoke('cachePrepare',[workerId])===null,'service worker review allowed')
    const evidence={before:row.before,after:row.after,neighborBefore,neighborAfter:await sessionB.getCacheSize(),hitsA:hits.get('A'),hitsB:hits.get('B'),measureMs,clearNativeMs,operationMs,continuity}
    console.log('PF3 native cache fixture PASS '+JSON.stringify(evidence))
    if(nonce){
      await sessionA.cookies.flushStore();await sessionB.cookies.flushStore()
      sessionA.flushStorageData();sessionB.flushStorageData()
      await writeFile(join(app.getPath('userData'),'cache-seed.json'),JSON.stringify({nonce,tabId,a,b,port:address.port,evidence}),{flag:'wx'})
      retain=true
    }
  }catch(error){
    console.error('PF3 fixture phase '+stage+': '+String(error)+(error instanceof Error?'\n'+error.stack:''))
    throw error
  }finally {
    dialog.showMessageBox=original
    if(popup&&!popup.isDestroyed())popup.destroy()
    try { if(tabId&&!retain)await dispatch({type:'tab/delete',id:tabId,wipeAccounts:true}) }
    finally {server.closeAllConnections();server.close()}
  }
}

export async function verifyCacheRestart(win:BrowserWindow,snapshot:WorkspaceSnapshot,nonce:string):Promise<void>{
  const root=app.getPath('userData')
  const seed=JSON.parse(await readFile(join(root,'cache-seed.json'),'utf8'))
  assert(seed.nonce===nonce&&isSafeId(seed.tabId)&&isSafeId(seed.a)&&isSafeId(seed.b)&&seed.a!==seed.b&&Number.isInteger(seed.port)&&seed.port>0&&seed.port<65536,'restart fixture identity')
  const tab=snapshot.tabs.find(t=>t.id===seed.tabId)
  assert(snapshot.tabs.length===1&&tab?.name==='PF3 fixture'&&tab.accountOrder.length===3&&tab.accountOrder.includes(seed.a)&&tab.accountOrder.includes(seed.b),'restart workspace mismatch')
  const url='http://127.0.0.1:'+seed.port+'/'
  for(const [id,name] of [[seed.a,'PF3 A'],[seed.b,'PF3 B']]){
    const account=snapshot.accounts[id]
    assert(account?.name===name&&account.status==='closed'&&account.homeUrl===url,'restart closed account identity')
  }
  let assetHits=0
  const server=createServer((req,res)=>{
    const sid=/pf3_sid=([AB])(?:;|$)/.exec(req.headers.cookie??'')?.[1]??'none'
    if(req.url==='/auth'){res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'text/plain'});res.end(sid)}
    else if(req.url==='/asset'){assetHits++;res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':524288,'Cache-Control':'public,max-age=3600,immutable'});res.end(Buffer.alloc(524288,7))}
    else{res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end('<!doctype html><title>PF3 restart fixture</title>')}
  })
  try{
    server.listen(seed.port,'127.0.0.1');await once(server,'listening')
    await shellReady(win)
    const dispatch=(action:WorkspaceAction)=>win.webContents.executeJavaScript('window.idleproject.dispatch('+JSON.stringify(action)+')')
    for(const [id,value] of [[seed.a,'A'],[seed.b,'B']]){
      await dispatch({type:'account/setStatus',id,status:'running'})
      const contents=await until(()=>{const wc=liveViews().get(id)?.view.webContents;return wc&&wc.getURL()===url&&!wc.isLoadingMainFrame()?wc:null},'restart native account')
      await sentinel(contents,value)
      await asset(contents)
      await dispatch({type:'account/setStatus',id,status:'closed'})
      await until(()=>ownedIdleCacheSession(id),'restart closed account')
    }
    assert(assetHits===0,'cache rebuilt in seed did not survive restart')
    await writeFile(join(root,'cache-restart.json'),JSON.stringify({ok:true,nonce,assetHits,version:app.getVersion()}),{flag:'wx'})
    console.log('PF3 native full process restart PASS (both account storage and HTTP cache)')
  }finally{server.closeAllConnections();server.close()}
}
