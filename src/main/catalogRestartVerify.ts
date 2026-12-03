import { app, type BrowserWindow, type Session } from 'electron'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { liveViews, syncViews, failNextViewForVerification } from './views'
import type { WorkspaceSnapshot } from '@shared/types'
import { exportMetadata } from '@shared/workspace'
import { isSafeId } from '@shared/security'

export type CatalogRestartPhase='seed'|'check'
const url='https://example.com/fixture-alpha'
const referral=url+'?ref=fixture'
const nameA='Catalog persistent A'
const nameB='Catalog persistent B'
const nameFailed='Catalog failed launch'
type Fixture={nonce:string;portable:boolean;version:string}
type Seed={nonce:string;tabId:string;ids:string[];closedId:string}

export function guardCatalogRestart(profile:string|undefined,portable:boolean):Fixture {
  if(!profile || !/^[a-f0-9]{32}$/.test(process.env.IDLEPROJECT_CATALOG_RESTART_NONCE??'')) throw Error('Missing restart fixture')
  const resolved=realpathSync.native(profile)
  const parent=dirname(resolved)
  if(basename(resolved)!==(portable?'IdleProject-data':'profile') ||
      !/^idleproject-catalog-restart-[A-Za-z0-9]+$/.test(basename(parent)) ||
      relative(realpathSync.native(tmpdir()),dirname(parent))!=='' || !lstatSync(profile).isDirectory()) throw Error('Unsafe restart profile')
  const file=join(parent,'restart-fixture.json')
  const stat=lstatSync(file)
  if(!stat.isFile() || stat.size>1024) throw Error('Invalid restart fixture')
  const data=JSON.parse(readFileSync(file,'utf8')) as Fixture
  if(data.nonce!==process.env.IDLEPROJECT_CATALOG_RESTART_NONCE || data.portable!==portable || data.version!==app.getVersion()) throw Error('Restart fixture mismatch')
  return data
}
function assert(value:unknown,label:string):asserts value {
  if(!value) throw Error('Catalog restart: '+label)
}
async function until(fn:()=>boolean|Promise<boolean>,label:string) {
  for(let i=0;i<100;i++){if(await fn())return;await new Promise(resolve=>setTimeout(resolve,100))}
  throw Error('Catalog restart timeout: '+label)
}
export async function verifyCatalogRestart(win:BrowserWindow,snapshot:WorkspaceSnapshot,source:string,phase:CatalogRestartPhase,fixture:Fixture):Promise<void> {
  const root=app.getPath('userData')
  const visits:string[]=[]
  const capture=(ses:Session)=>{
    ses.protocol.handle('https',req=>{
      if(req.url!==url && req.url!==referral) return new Response('blocked',{status:403})
      visits.push(req.url)
      return new Response('<!doctype html><title>Catalog restart fixture</title>',{headers:{'content-type':'text/html; charset=utf-8'}})
    })
  }
  app.on('session-created',capture)
  const run=(js:string)=>win.webContents.executeJavaScript(js,true)
  const state=()=>run('window.idleproject.getState()') as Promise<WorkspaceSnapshot>
  const send=(request:object,token:string)=>run('window.idleproject.launchCatalogGame('+JSON.stringify(request)+','+JSON.stringify(token)+')') as Promise<WorkspaceSnapshot>
  const waitView=async(id:string,expected:string)=>{
    await until(()=>{const wc=liveViews().get(id)?.view.webContents;return Boolean(wc && !wc.isDestroyed() && wc.getURL()===expected && !wc.isLoadingMainFrame())},'native view')
    return liveViews().get(id)!.view.webContents
  }
  try {
    await until(()=>run('Boolean(window.idleproject && document.querySelector("#root")?.children.length)').catch(()=>false),'trusted shell')
    let seed:Seed
    if(phase==='seed') {
      assert(source==='new' && snapshot.tabs.length===0,'seed must be empty')
      const catalog=await run('window.idleproject.getCatalogSnapshot()') as {catalog:{revision:number}}
      const base={id:'fixture-alpha',revision:catalog.catalog.revision}
      const request={...base,name:nameA,referral:true,newTabName:'Persistent game',firstTab:true}
      const token=randomUUID()
      await Promise.all([send(request,token),send(request,token)])
      let current=await state()
      assert(current.tabs.length===1 && Object.keys(current.accounts).length===1,'concurrent IPC duplicate')
      const a=Object.values(current.accounts)[0]
      const av=await waitView(a.id,referral)
      const conflict=await send({...request,name:'Different'},token).then(()=>false,()=>true)
      assert(conflict,'reused token with changed payload accepted')
      await send({...base,name:nameB,referral:false,tabId:a.tabId},randomUUID())
      current=await state()
      const b=Object.values(current.accounts).find(a=>a.name===nameB)
      assert(b && current.tabs.length===1,'second account')
      const bv=await waitView(b.id,url)
      failNextViewForVerification()
      const failedRequest={...base,name:nameFailed,referral:true,tabId:a.tabId}
      const failedToken=randomUUID()
      await send(failedRequest,failedToken)
      await send(failedRequest,failedToken)
      current=await state()
      const failed=Object.values(current.accounts).find(a=>a.name===nameFailed)
      assert(failed?.status==='closed' && !liveViews().has(failed.id) && Object.keys(current.accounts).length===3,'native failure did not preserve one closed account')
      assert(visits.filter(v=>v===referral).length===1,'referral replay after failure')
      for(const [index,wc] of [av,bv].entries()) {
        const value=fixture.nonce+'-'+index
        await wc.executeJavaScript('localStorage.setItem("catalog-restart",'+JSON.stringify(value)+')')
        await wc.session.cookies.set({url,name:'catalog-restart',value,expirationDate:Date.now()/1000+3600,path:'/'})
        wc.session.flushStorageData()
        await wc.session.cookies.flushStore()
      }
      seed={nonce:fixture.nonce,tabId:a.tabId,ids:[a.id,b.id],closedId:failed.id}
      await writeFile(join(root,'catalog-restart-seeded.json'),JSON.stringify(seed),{flag:'wx'})
      console.log('Verified concurrent launch receipt, changed-payload rejection and native creation failure preserving one closed account')
    } else {
      const raw=await readFile(join(root,'catalog-restart-seeded.json'),'utf8')
      assert(raw.length<2048,'seed marker size')
      seed=JSON.parse(raw) as Seed
      assert(seed.nonce===fixture.nonce && isSafeId(seed.tabId) && Array.isArray(seed.ids) && seed.ids.length===2 && seed.ids.every(isSafeId) && isSafeId(seed.closedId),'seed identity')
      assert(source==='primary' && snapshot.tabs.length===1 && snapshot.tabs[0].id===seed.tabId &&
        snapshot.tabs[0].accountOrder.join(',')===[...seed.ids,seed.closedId].join(',') &&
        Object.keys(snapshot.accounts).length===3,'disk workspace identity')
      assert(snapshot.accounts[seed.closedId]?.status==='closed','failed account did not persist closed')
      assert(seed.ids.every(id=>snapshot.accounts[id]?.status==='running'),'running state lost')
      syncViews(snapshot)
      for(const [index,id] of seed.ids.entries()) {
        const wc=await waitView(id,url)
        const expected=fixture.nonce+'-'+index
        assert(await wc.executeJavaScript('localStorage.getItem("catalog-restart")')===expected,'persistent localStorage')
        assert((await wc.session.cookies.get({url,name:'catalog-restart'}))[0]?.value===expected,'persistent cookie')
      }
      assert(!liveViews().has(seed.closedId) && !visits.includes(referral),'restart reapplied referral or started failed account')
      console.log('Verified full process restart: exact tab/account IDs, isolated persistent cookies/localStorage, canonical navigation, closed failed account')
    }
    const current=await state()
    assert(Object.values(current.accounts).every(a=>a.url===url && a.homeUrl===url),'persisted referral URL')
    assert(!JSON.stringify(exportMetadata(current)).includes('?ref=fixture'),'referral in export')
    await writeFile(join(root,'catalog-restart-result.json'),JSON.stringify({nonce:fixture.nonce,phase,ok:true,accounts:3,version:app.getVersion()}))
  } finally {app.removeListener('session-created',capture)}
}
