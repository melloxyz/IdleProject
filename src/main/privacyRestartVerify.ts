import { app, session, BrowserWindow, type WebContents } from 'electron'
import { readFileSync, lstatSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { guardAccountPrivacyProfile } from './accountPrivacyVerify'
import { liveViews } from './views'
import { saveSnapshot, retireAccounts, beginSessionClear, pendingRetirements, pendingSessionClears } from './persistence'
import { partitionForAccount } from '@shared/partition'
import { isSafeId } from '@shared/security'
import type { WorkspaceSnapshot } from '@shared/types'

export type PrivacyRestartPhase='seed'|'check'
type Fixture={nonce:string;url:string}
export function guardPrivacyRestart(profile:string|undefined):Fixture{
  guardAccountPrivacyProfile(profile)
  if(app.isPackaged||!profile)throw Error('Source verification only')
  const path=join(dirname(profile),'privacy-restart.json')
  const stat=lstatSync(path)
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>1024)throw Error('Invalid restart fixture')
  const data=JSON.parse(readFileSync(path,'utf8')) as Fixture
  if(!/^[a-f0-9]{32}$/.test(data.nonce)||data.nonce!==process.env.IDLEPROJECT_PRIVACY_RESTART_NONCE||!/^http:\/\/127\.0\.0\.1:\d{1,5}\/$/.test(data.url))throw Error('Invalid restart fixture')
  return data
}
function assert(v:unknown,label:string):asserts v{if(!v)throw Error('AS2 recovery: '+label)}
async function until(fn:()=>boolean|Promise<boolean>){for(let i=0;i<100;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100))}throw Error('AS2 recovery view timeout')}
export async function verifyPrivacyRestart(win:BrowserWindow,phase:PrivacyRestartPhase,fixture:Fixture,source:string):Promise<void>{
  const profile=app.getPath('userData'),url=fixture.url
  const run=(js:string)=>win.webContents.executeJavaScript(js)
  const state=()=>run('window.idleproject.getState()') as Promise<WorkspaceSnapshot>
  const dispatch=(action:object)=>run('window.idleproject.dispatch('+JSON.stringify(action)+')') as Promise<WorkspaceSnapshot>
  const marker=(n:number)=>fixture.nonce+'-'+n
  const start=async(id:string)=>{
    await dispatch({type:'account/setStatus',id,status:'running'})
    await until(()=>{const wc=liveViews().get(id)?.view.webContents;return !!wc&&!wc.isDestroyed()&&wc.getURL()===url&&!wc.isLoadingMainFrame()})
    return liveViews().get(id)!.view.webContents
  }
  const verify=async(wc:WebContents,index:number,present:boolean)=>{
    const cookies=await wc.session.cookies.get({url,name:'as2-restart'})
    assert(present?cookies.length===1&&cookies[0].value===marker(index):cookies.length===0,'cookie scope')
    assert(await wc.executeJavaScript('localStorage.getItem("as2-restart") === '+JSON.stringify(present?marker(index):null)),'local storage scope')
    assert(await wc.executeJavaScript('(async()=>{const dbs=await indexedDB.databases();const cache=await caches.keys();return dbs.some(x=>x.name==="restart-fixture")==='+present+'&&cache.includes("restart-fixture")==='+present+'})()'),'database and cache scope')
  }
  if(phase==='seed'){
    assert(source==='new'&&(await state()).tabs.length===0,'empty seed')
    const tab=(await dispatch({type:'tab/create',name:'Recovery fixture',baseUrl:url})).tabs[0]
    const ids:string[]=[]
    for(let i=0;i<3;i++){
      const s=await dispatch({type:'account/create',tabId:tab.id,name:'Synthetic recovery '+i})
      const id=s.tabs[0].accountOrder.at(-1)!
      ids.push(id)
      const wc=await start(id)
      await wc.executeJavaScript('localStorage.setItem("as2-restart",'+JSON.stringify(marker(i))+')')
      await wc.executeJavaScript('(async()=>{await new Promise((resolve,reject)=>{const q=indexedDB.open("restart-fixture",1);q.onupgradeneeded=()=>q.result.createObjectStore("data");q.onerror=reject;q.onsuccess=()=>{q.result.close();resolve()}});await caches.open("restart-fixture")})()')
      await wc.session.cookies.set({url,name:'as2-restart',value:marker(i),expirationDate:Date.now()/1000+3600,httpOnly:true,path:'/'})
      wc.session.flushStorageData();await wc.session.cookies.flushStore()
      await verify(wc,i,true)
    }
    await saveSnapshot(await state())
    await dispatch({type:'account/rename',id:ids[2],name:'Neighbor'})
    await saveSnapshot(await state())
    await writeFile(join(profile,'privacy-seed.json'),JSON.stringify(ids),{flag:'wx'})
    await retireAccounts([ids[0]])
    await beginSessionClear(ids[1])
    // Exact interruption point: durable intent exists, old authenticated storage and metadata remain.
    console.log('AS2 recovery seed PASS')
    app.exit(73)
    return
  }
  const ids=JSON.parse(await readFile(join(profile,'privacy-seed.json'),'utf8')) as string[]
  assert(source==='backup'&&Array.isArray(ids)&&ids.length===3&&ids.every(isSafeId)&&new Set(ids).size===3,'backup identity')
  const snapshot=await state()
  assert(!snapshot.accounts[ids[0]]&&snapshot.accounts[ids[1]]?.status==='closed'&&!!snapshot.accounts[ids[2]],'retired and pending metadata')
  assert(!pendingRetirements().length&&!pendingSessionClears().length,'journal recovery finished')
  const removed=new BrowserWindow({show:false,webPreferences:{session:session.fromPartition(partitionForAccount(ids[0])),sandbox:true,contextIsolation:true,nodeIntegration:false}})
  try{await removed.loadURL(url);await verify(removed.webContents,0,false)}finally{removed.destroy()}
  await verify(await start(ids[1]),1,false)
  await verify(await start(ids[2]),2,true)
  console.log('AS2 recovery check PASS')
}
