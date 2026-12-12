import { app, session, BrowserWindow, type WebContents } from 'electron'
import { readFileSync, lstatSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { guardAccountPrivacyProfile } from './accountPrivacyVerify'
import { validatePrivacyRestartMarker, type PrivacyRestartInvocation } from '@shared/privacyRestartPolicy'
import { liveViews, syncViews } from './views'
import { saveSnapshot, retireAccounts, beginSessionClear, pendingRetirements, pendingSessionClears } from './persistence'
import { partitionForAccount } from '@shared/partition'
import { isSafeId } from '@shared/security'
import type { WorkspaceSnapshot } from '@shared/types'

export type PrivacyRestartPhase='seed'|'interrupt'|'check'
type Fixture={nonce:string;url:string}
export function guardPrivacyRestart(profile:string|undefined,invocation:PrivacyRestartInvocation):Fixture{
  guardAccountPrivacyProfile(profile)
  if(!profile)throw Error('Missing isolated privacy restart profile')
  const path=join(dirname(profile),'privacy-restart.json')
  const stat=lstatSync(path)
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>1024)throw Error('Invalid restart fixture')
  const data:unknown=JSON.parse(readFileSync(path,'utf8'))
  if(!validatePrivacyRestartMarker(data,invocation))throw Error('Invalid restart fixture')
  return data
}
function assert(v:unknown,label:string):asserts v{if(!v)throw Error('AS2 recovery: '+label)}
async function until(fn:()=>boolean|Promise<boolean>){for(let i=0;i<100;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100))}throw Error('AS2 recovery view timeout')}
export async function verifyPrivacyRestart(win:BrowserWindow,phase:PrivacyRestartPhase,fixture:Fixture,source:string):Promise<void>{
  const profile=app.getPath('userData')
  const origins=[fixture.url,fixture.url.replace('127.0.0.1','localhost')]
  const origin=(i:number)=>origins[Math.floor(i/2)]
  const run=(js:string)=>win.webContents.executeJavaScript(js)
  const state=()=>run('window.idleproject.getState()') as Promise<WorkspaceSnapshot>
  const dispatch=(action:object)=>run('window.idleproject.dispatch('+JSON.stringify(action)+')') as Promise<WorkspaceSnapshot>
  const marker=(n:number)=>fixture.nonce+'-'+n
  const start=async(id:string,index:number)=>{
    await dispatch({type:'account/setStatus',id,status:'running'})
    await until(()=>{const wc=liveViews().get(id)?.view.webContents;return !!wc&&!wc.isDestroyed()&&wc.getURL()===origin(index)&&!wc.isLoadingMainFrame()})
    return liveViews().get(id)!.view.webContents
  }
  const verify=async(wc:WebContents,index:number,present:boolean)=>{
    const cookies=await wc.session.cookies.get({name:'as2-restart'})
    assert(present?cookies.length===1&&cookies[0].value===marker(index)&&cookies[0].httpOnly:cookies.length===0,'cookie scope')
    assert(await wc.executeJavaScript('localStorage.getItem("as2-restart") === '+JSON.stringify(present?marker(index):null)),'local storage scope')
    const expected=JSON.stringify(marker(index))
    const script='(async()=>{const dbs=await indexedDB.databases();const keys=await caches.keys();const workers=await navigator.serviceWorker.getRegistrations();'+
      (present?'if(!dbs.some(x=>x.name==="restart-fixture")||!keys.includes("restart-fixture")||workers.length!==1)return false;const value=await new Promise((resolve,reject)=>{const q=indexedDB.open("restart-fixture",1);q.onerror=reject;q.onsuccess=()=>{const db=q.result;const tx=db.transaction("data");const r=tx.objectStore("data").get("marker");r.onsuccess=()=>resolve(r.result);r.onerror=reject;tx.oncomplete=()=>db.close()}});const c=await caches.open("restart-fixture");const hit=await c.match("/restart-marker");return value==='+expected+'&&!!hit&&await hit.text()==='+expected:
      'return !dbs.some(x=>x.name==="restart-fixture")&&!keys.includes("restart-fixture")&&workers.length===0')+'})()'
    assert(await wc.executeJavaScript(script),'exact database cache and worker scope')
  }
  await until(()=>run('Boolean(window.idleproject && document.querySelector("#root")?.children.length)').catch(()=>false))
  if(phase==='seed'){
    assert(source==='new'&&(await state()).tabs.length===0,'empty seed')
    const ids:string[]=[]
    for(let game=0;game<2;game++){
      const tab=(await dispatch({type:'tab/create',name:'Recovery fixture',baseUrl:origins[game]})).tabs.at(-1)!
      for(let n=0;n<2;n++){
        const i=game*2+n
        const s=await dispatch({type:'account/create',tabId:tab.id,name:'Synthetic recovery'})
        const id=s.tabs.find(t=>t.id===tab.id)!.accountOrder.at(-1)!
        ids.push(id)
        const wc=await start(id,i)
        await wc.executeJavaScript('(async()=>{const marker='+JSON.stringify(marker(i))+';localStorage.setItem("as2-restart",marker);await new Promise((resolve,reject)=>{const q=indexedDB.open("restart-fixture",1);q.onupgradeneeded=()=>q.result.createObjectStore("data");q.onerror=reject;q.onsuccess=()=>{const db=q.result;const tx=db.transaction("data","readwrite");tx.objectStore("data").put(marker,"marker");tx.oncomplete=()=>{db.close();resolve()};tx.onerror=reject}});const cache=await caches.open("restart-fixture");await cache.put("/restart-marker",new Response(marker));await navigator.serviceWorker.register("/worker.js");await navigator.serviceWorker.ready})()')
        await wc.session.cookies.set({url:origin(i),name:'as2-restart',value:marker(i),expirationDate:Date.now()/1000+3600,httpOnly:true,path:'/'})
        wc.session.flushStorageData();await wc.session.cookies.flushStore()
        await verify(wc,i,true)
      }
    }
    await saveSnapshot(await state())
    await writeFile(join(profile,'privacy-seed.json'),JSON.stringify(ids),{flag:'wx'})
    console.log('AS2 recovery seed PASS')
    return
  }
  const ids=JSON.parse(await readFile(join(profile,'privacy-seed.json'),'utf8')) as string[]
  assert(Array.isArray(ids)&&ids.length===4&&ids.every(isSafeId)&&new Set(ids).size===4,'restart identities')
  if(phase==='interrupt'){
    assert(source==='primary','ordinary restart source')
    const snapshot=await state()
    assert(ids.every(id=>!!snapshot.accounts[id]),'ordinary restart account identities')
    syncViews(snapshot)
    const views:WebContents[]=[]
    for(let i=0;i<4;i++){
      const wc=await start(ids[i],i)
      views.push(wc)
      await verify(wc,i,true)
    }
    assert(new Set(views.map(wc=>wc.session)).size===4,'ordinary restart partition isolation')
    console.log('AS2 ordinary four-account restart exact storage and workers PASS')
    await saveSnapshot(await state())
    await dispatch({type:'account/rename',id:ids[3],name:'Neighbor'})
    await saveSnapshot(await state())
    await retireAccounts([ids[0]])
    await beginSessionClear(ids[1])
    console.log('AS2 recovery interrupt PASS')
    app.exit(73)
    return
  }
  assert(source==='backup','backup source')
  const snapshot=await state()
  assert(!snapshot.accounts[ids[0]]&&snapshot.accounts[ids[1]]?.status==='closed'&&ids.slice(2).every(id=>!!snapshot.accounts[id]),'retired and pending metadata')
  assert(!pendingRetirements().length&&!pendingSessionClears().length,'journal recovery finished')
  const removed=new BrowserWindow({show:false,webPreferences:{session:session.fromPartition(partitionForAccount(ids[0])),sandbox:true,contextIsolation:true,nodeIntegration:false}})
  try{await removed.loadURL(origin(0));await verify(removed.webContents,0,false)}finally{removed.destroy()}
  await verify(await start(ids[1],1),1,false)
  for(let i=2;i<4;i++)await verify(await start(ids[i],i),i,true)
  console.log('AS2 recovery check PASS')
}
