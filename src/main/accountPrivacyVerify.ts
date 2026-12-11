import { app, dialog, clipboard, shell, BrowserWindow, type Session, type WebContents } from 'electron'
import { randomBytes } from 'node:crypto'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { readFile, readdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { lstatSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import type { WorkspaceSnapshot } from '@shared/types'
import { scanPrivacyMarkers } from '@shared/privacyEvidence'
import { liveViews } from './views'
import { flushDiagnostics } from './diagnostics'
import { saveSnapshot, checkpointSnapshot, workspaceCrypto, pendingSessionClears } from './persistence'
import { readBounded, STORE_FILE, BACKUP_FILE } from '@shared/workspaceStore'
import { DiagnosticLog } from '@shared/diagnosticLog'
import { requestCatalog, requestAsset } from './catalog/transport'
import { requestMarketplaceBundle } from './marketplace/transport'
import { readPublicBytes } from './updateFeed'

type Identity = { username: string; password: string; cookie: string; token: string; storage: string }
const identity = (): Identity => {
  const marker = () => 'as2-' + randomBytes(24).toString('hex')
  return { username: marker(), password: marker(), cookie: marker(), token: marker(), storage: marker() }
}
class FixtureFailure extends Error {}
function check(ok: unknown, label: string): asserts ok {
  if (!ok) throw new FixtureFailure('AS2 fixture: ' + label)
}
async function until(test: () => boolean | Promise<boolean>, label: string): Promise<void> {
  for (let i=0; i<100; i++) {
    if (await test()) return
    await new Promise(resolve => setTimeout(resolve,100))
  }
  throw new FixtureFailure('AS2 fixture timeout: '+label)
}
const page = '<!doctype html><meta charset="utf-8"><title>Synthetic account fixture</title><form id="login"><input name="user"><input name="password" type="password"></form>'
function gameServer(identities: readonly Identity[]) {
  const logged = new Set<Identity>()
  const authorized = new Set<Identity>()
  const oauth:{provider?:{path:string;location:string;visits:number};callback?:{path:string;cookie:string;visits:number}}={}
  const pending=new Map<Identity,ServerResponse>()
  const server = createServer(async (req,res) => {
    try {
      res.setHeader('Cache-Control','no-store')
      if(req.method==='GET'&&oauth.provider&&req.url===oauth.provider.path){
        if(req.headers.cookie){res.writeHead(403);res.end();return}
        oauth.provider.visits++
        res.writeHead(302,{Location:oauth.provider.location});res.end();return
      }
      if(req.method==='GET'&&oauth.callback&&req.url===oauth.callback.path){
        const cookies=req.headers.cookie??''
        if(cookies&&!cookies.split(/;\s*/).includes('as2sid='+oauth.callback.cookie)){res.writeHead(403);res.end();return}
        oauth.callback.visits++
        res.writeHead(302,{Location:'/popup'});res.end();return
      }
      if(req.method==='GET'&&req.url==='/slow-write'){
        const match=identities.find(v=>(req.headers.cookie??'').split(/;\s*/).includes('as2sid='+v.cookie))
        if(!match||pending.has(match)){res.writeHead(403);res.end();return}
        pending.set(match,res)
        return
      }
      if(req.method==='GET'&&req.url==='/worker.js'){
        res.writeHead(200,{'Content-Type':'application/javascript'});res.end('self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));self.addEventListener("message",e=>{e.ports[0].postMessage("scheduled");e.waitUntil(new Promise(r=>setTimeout(r,1000)).then(async()=>{const c=await caches.open("as2-late");await c.put("/late",new Response(e.data))}))});');return
      }
      if (req.method === 'GET' && (req.url === '/' || req.url === '/popup' || req.url === '/frame')) {
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}); res.end(page); return
      }
      if (req.method === 'POST' && req.url === '/login') {
        let bytes=0
        const chunks: Buffer[]=[]
        for await (const chunk of req) {
          const part=Buffer.from(chunk)
          bytes+=part.length
          if(bytes>2048){res.writeHead(413);res.end();return}
          chunks.push(part)
        }
        const input=JSON.parse(Buffer.concat(chunks).toString('utf8'))
        const match=identities.find(v=>v.username===input.user && v.password===input.password)
        if(!match){res.writeHead(403);res.end();return}
        logged.add(match)
        res.writeHead(200,{'Content-Type':'application/json','Set-Cookie':'as2sid='+match.cookie+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600'})
        res.end(JSON.stringify({token:match.token,storage:match.storage}));return
      }
      if(req.method==='GET'&&req.url==='/whoami'){
        const match=identities.find(v=>req.headers.authorization==='Bearer '+v.token&&
          (req.headers.cookie??'').split(/;\s*/).includes('as2sid='+v.cookie))
        if(match){authorized.add(match);res.writeHead(200);res.end('ok');return}
        res.writeHead(401);res.end();return
      }
      res.writeHead(404);res.end()
    } catch { if(!res.headersSent)res.writeHead(400);res.end() }
  })
  server.requestTimeout=5000
  server.headersTimeout=5000
  const release=(value:Identity)=>{
    const response=pending.get(value)
    check(response,'missing controlled late response')
    pending.delete(value)
    if(response.destroyed||response.writableEnded)return false
    response.writeHead(200,{'Set-Cookie':'as2sid='+value.cookie+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600'})
    response.end(value.storage)
    return true
  }
  return {server,logged,authorized,oauth,pending,release}
}
async function start(server: Server, host: string): Promise<string> {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address=server.address()
  check(address&&typeof address!=='string','loopback address')
  return 'http://'+host+':'+address.port+'/'
}
async function login(contents: WebContents, value: Identity): Promise<string> {
  const script = '(async()=>{let step="form";try{const form=document.querySelector("#login");form.elements.user.value='+JSON.stringify(value.username)+
    ';form.elements.password.value='+JSON.stringify(value.password)+
    ';step="post";const r=await fetch("/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({user:form.elements.user.value,password:form.elements.password.value})});'+
    'form.reset();if(!r.ok)return "post-rejected";const data=await r.json();step="web-storage";localStorage.setItem("as2-token",data.token);sessionStorage.setItem("as2-session",data.storage);'+
    'step="indexed-db";await new Promise((resolve,reject)=>{const q=indexedDB.open("as2-fixture",1);q.onupgradeneeded=()=>q.result.createObjectStore("data");q.onerror=reject;q.onsuccess=()=>{const db=q.result;const tx=db.transaction("data","readwrite");tx.objectStore("data").put(data.storage,"marker");tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>{db.close();reject()}}});'+
    'step="cache-storage";const cache=await caches.open("as2-fixture");await cache.put("/as2-cache",new Response(data.storage));'+
    'step="worker";await navigator.serviceWorker.register("/worker.js");await navigator.serviceWorker.ready;'+
    'step="auth-request";return !document.cookie.includes("as2sid=")&&(await fetch("/whoami",{headers:{Authorization:"Bearer "+data.token}})).ok?"ok":"auth-rejected"}catch{return step}})()'
  return contents.executeJavaScript(script)
}
async function hasState(contents: WebContents, value: Identity, sessionExpected: boolean): Promise<boolean> {
  const script='(async()=>{let step="values";try{const token='+JSON.stringify(value.token)+',storage='+JSON.stringify(value.storage)+
    ';step="indexed-db";const idb=await new Promise((resolve,reject)=>{const q=indexedDB.open("as2-fixture",1);q.onupgradeneeded=()=>q.result.createObjectStore("data");q.onerror=reject;q.onsuccess=()=>{const db=q.result;const tx=db.transaction("data","readonly");const get=tx.objectStore("data").get("marker");get.onsuccess=()=>resolve(get.result);get.onerror=reject;tx.oncomplete=()=>db.close()}});'+
    'step="cache-storage";const cache=await caches.open("as2-fixture");const hit=await cache.match("/as2-cache");return localStorage.getItem("as2-token")===token&&'+
    (sessionExpected?'sessionStorage.getItem("as2-session")===storage&&':'')+
    'idb===storage&&!!hit&&await hit.text()===storage&&(await navigator.serviceWorker.getRegistrations()).length===1&&(await fetch("/whoami",{headers:{Authorization:"Bearer "+token}})).ok?"ok":"mismatch"}catch{return step}})()'
  const result=await contents.executeJavaScript(script)
  check(result==='ok','state read phase '+(['values','indexed-db','cache-storage','mismatch'].includes(result)?result:'unknown'))
  return true
}

async function scheduleWorkerWrite(contents:WebContents,marker:string):Promise<boolean>{
  return contents.executeJavaScript('(async()=>{const reg=await navigator.serviceWorker.ready;const ch=new MessageChannel();const ack=new Promise(resolve=>{ch.port1.onmessage=e=>{ch.port1.close();resolve(e.data==="scheduled")}});reg.active.postMessage('+JSON.stringify(marker)+',[ch.port2]);return ack})()')
}
async function hasNoSession(contents:WebContents,value:Identity):Promise<boolean>{
  const script='(async()=>localStorage.getItem("as2-token")===null&&sessionStorage.getItem("as2-session")===null&&localStorage.getItem("as2-late-network")===null&&'+
    '!(await indexedDB.databases()).some(v=>v.name==="as2-fixture")&&!(await caches.keys()).some(v=>v==="as2-fixture"||v==="as2-late")&&(await navigator.serviceWorker.getRegistrations()).length===0&&'+
    '(await fetch("/whoami",{headers:{Authorization:"Bearer "+'+JSON.stringify(value.token)+'}})).status===401)()'
  return (await contents.session.cookies.get({name:'as2sid'})).length===0&&await contents.executeJavaScript(script)
}

async function verifyOutputPrivacy(shellContents:WebContents,snapshot:WorkspaceSnapshot,markers:string[]):Promise<void>{
  const profile=app.getPath('userData')
  const root=await mkdtemp(join(dirname(profile),'outputs-'))
  const save=dialog.showSaveDialog,copy=clipboard.writeText,open=shell.openExternal
  const captured:string[]=[],destinations:string[]=[]
  const run=(js:string)=>shellContents.executeJavaScript(js)
  const scan=(id:string,content:string|Buffer)=>check(scanPrivacyMarkers([{id,content}],markers).ok,'private marker in '+id)
  try{
    await saveSnapshot(snapshot)
    await checkpointSnapshot(snapshot)
    const files=(await readdir(profile)).filter(n=>n===STORE_FILE||n===BACKUP_FILE||n.startsWith('workspace.pre-import-'))
    check(files.includes(STORE_FILE)&&files.some(n=>n.startsWith('workspace.pre-import-')),'persisted evidence missing')
    for(const name of files){
      const raw=await readBounded(join(profile,name),16*1024*1024)
      scan('workspace',raw)
      const envelope=JSON.parse(raw.toString()) as {encoding:string;payload:string}
      const bytes=Buffer.from(envelope.payload,'base64')
      const decoded=envelope.encoding==='encrypted'?await workspaceCrypto.decrypt(bytes):bytes.toString()
      scan('workspace',typeof decoded==='string'?decoded:decoded.text)
    }
    for(const [method,file] of [['exportWorkspace','workspace.json'],['exportGameList','games.json']]){
      const target=join(root,file)
      dialog.showSaveDialog=async()=>({canceled:false,filePath:target})
      check(await run('window.idleproject.'+method+'()'),'actual export failed')
      const bytes=await readBounded(target)
      scan('export',bytes)
      check(JSON.parse(bytes.toString()).tabs.length>0,'empty export')
    }
    await flushDiagnostics()
    for(const name of ['events.jsonl','events.previous.jsonl']){
      try{scan('diagnostics',await readBounded(join(profile,'diagnostics',name)))}
      catch(error){if(name==='events.jsonl'||(error as NodeJS.ErrnoException).code!=='ENOENT')throw error}
    }
    const log=new DiagnosticLog(join(root,'rotation'),240)
    for(let i=0;i<8;i++)await log.write('ipc-rejected',markers[i%markers.length])
    await log.flush()
    for(const name of ['events.jsonl','events.previous.jsonl'])scan('diagnostics',await readBounded(join(root,'rotation',name)))
    const draft={kind:'bug',summary:'Synthetic privacy check',description:'Check approved diagnostic projection',expected:'No automatic session data',steps:'Local test'}
    const selection={metadata:true,events:true,extensions:true}
    clipboard.writeText=async text=>{captured.push(text)}
    shell.openExternal=async url=>{destinations.push(url)}
    for(const format of ['json','text']){
      const preview=await run('window.idleproject.prepareSupportReport('+JSON.stringify({draft,selection,format})+')') as {id:string;content:string}
      check(preview?.content,'support preview missing')
      scan('support',preview.content)
      const target=join(root,'report.'+(format==='json'?'json':'txt'))
      dialog.showSaveDialog=async()=>({canceled:false,filePath:target})
      check(await run('window.idleproject.exportSupportReport('+JSON.stringify({id:preview.id,action:'save'})+')')==='saved','support save failed')
      const bytes=await readBounded(target)
      check(bytes.toString()===preview.content,'reviewed file differs')
      scan('support',bytes)
    }
    const publicPreview=await run('window.idleproject.preparePublicSupportReport('+JSON.stringify({purpose:'public',draft,selection})+')') as {id:string;content:string;destination:string}
    check(publicPreview?.content,'public preview missing')
    scan('support',publicPreview.content)
    check(await run('window.idleproject.handoffPublicSupportReport('+JSON.stringify({id:publicPreview.id,acknowledged:true})+')')==='opened','public adapter failed')
    check(captured.length===1&&captured[0]===publicPreview.content&&destinations.length===1&&destinations[0]===publicPreview.destination,'public adapter mismatch')
    scan('support',captured[0])
    scan('egress',destinations[0])
    const requests:string[]=[],wire:string[]=[]
    const sink=createServer((req,res)=>{
      wire.push(JSON.stringify({url:req.url,method:req.method,headers:req.headers}))
      if(req.url==='/update-redirect'){res.writeHead(302,{Location:'https://github.com/melloxyz/IdleProject/releases'});res.end();return}
      if(req.url==='/update-reject'){res.writeHead(302,{Location:'https://invalid.example/rejected'});res.end();return}
      res.writeHead(200,{'Content-Type':'application/json'});res.end('{}')
    })
    try{
      const sinkUrl=await start(sink,'127.0.0.1')
      const fetcher:typeof fetch=async(input,options)=>{
        check(options?.credentials==='omit'&&options.referrerPolicy==='no-referrer','transport credentials policy')
        const request=new Request(input,options)
        check(request.method==='GET'&&request.body===null,'unexpected transport body')
        requests.push(JSON.stringify({url:request.url,method:request.method,headers:[...request.headers],body:await request.text()}))
        const target=new URL(request.url)
        const path=target.searchParams.has('as2redirect')?'update-redirect':target.searchParams.has('as2reject')?'update-reject':'request'
        const response=await fetch(new URL(path,sinkUrl),{method:request.method,headers:request.headers,credentials:'omit',referrerPolicy:'no-referrer',redirect:'manual',signal:AbortSignal.timeout(5000)})
        // The adapter still validates its real production destination; only the test transport is rerouted.
        return new Response(response.body,{status:response.status,headers:response.headers})
      }
      await requestCatalog(null,fetcher)
      await requestAsset('catalog/assets/pokeidle-io.webp',fetcher)
      await requestMarketplaceBundle(fetcher)
      await readPublicBytes('https://api.github.com/repos/melloxyz/IdleProject/releases?as2redirect=1',1024,fetcher)
      const rejected=await readPublicBytes('https://api.github.com/repos/melloxyz/IdleProject/releases?as2reject=1',1024,fetcher).then(()=>false,()=>true)
      check(rejected&&requests.length===6&&wire.length===6,'transport redirect policy or wire evidence missing')
      for(const request of [...requests,...wire])scan('egress',request)
      check(!scanPrivacyMarkers([{id:'egress',content:JSON.stringify({authorization:markers[0]})}],markers).ok,'egress scanner positive control')
      console.log('AS2 isolated loopback transport and redirect checks PASS')
    }finally{sink.closeAllConnections();sink.close()}
    console.log('AS2 active-session persisted bytes, exports, rotated diagnostics, support file/clipboard adapters and catalog/marketplace request projection PASS')
  }finally{dialog.showSaveDialog=save;clipboard.writeText=copy;shell.openExternal=open;await rm(root,{recursive:true,force:true})}
}

export function guardAccountPrivacyProfile(profile:string|undefined):void {
  if(!profile)throw new Error('Missing privacy fixture profile')
  const canonical=realpathSync.native(profile)
  const parent=dirname(canonical)
  if(!lstatSync(profile).isDirectory()||lstatSync(profile).isSymbolicLink()||!['profile','IdleProject-data'].includes(basename(canonical))||!(/^(?:idleproject-isolation-|ip-iso-)[A-Za-z0-9]+$/.test(basename(parent)))||relative(realpathSync.native(tmpdir()),dirname(parent))!=='')throw new Error('Unsafe privacy fixture profile')
}

/** First AS2 fixture milestone, not the complete privacy acceptance suite. Only invoked by isolated smoke. */
export async function verifyAccountPrivacyFixture(chrome: BrowserWindow): Promise<void> {
  if (!process.argv.includes('--verify-isolation') || process.env.IDLEPROJECT_VERIFY_RESULT !== '1') throw new Error('Isolated verification required')
  guardAccountPrivacyProfile(app.getPath('userData'))
  const values=Array.from({length:4},identity)
  const outputMarker='as2-'+randomBytes(24).toString('hex')
  const markers=values.flatMap(v=>Object.values(v)).concat(outputMarker)
  await writeFile(join(dirname(app.getPath('userData')),'as2-output-markers.json'),JSON.stringify(markers),{flag:'wx',mode:0o600})
  const fixtures=[gameServer(values.slice(0,2)),gameServer(values.slice(2))]
  const origins:string[]=[]
  const tabs:string[]=[]
  const accounts:string[]=[]
  const contents:WebContents[]=[]
  let popup:BrowserWindow|undefined
  const shell=chrome.webContents
  const dispatch=(action:object)=>shell.executeJavaScript('window.idleproject.dispatch('+JSON.stringify(action)+')') as Promise<WorkspaceSnapshot>
  const state=()=>shell.executeJavaScript('window.idleproject.getState()') as Promise<WorkspaceSnapshot>
  const waitView=async(id:string,url:string)=>{
    await until(()=>{const wc=liveViews().get(id)?.view.webContents;return !!wc&&!wc.isDestroyed()&&wc.getURL()===url&&!wc.isLoadingMainFrame()},'native fixture view')
    return liveViews().get(id)!.view.webContents
  }
  const inspectRemoved=async(ses:Session,url:string,value:Identity)=>{
    const probe=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}})
    try{
      await probe.loadURL(url)
      check(await hasNoSession(probe.webContents,value),'removed partition retained authentication or storage')
    }finally{probe.destroy()}
  }
  const started=Date.now()
  let failure:Error|undefined
  let stage='startup'
  try {
    origins.push(await start(fixtures[0].server,'127.0.0.1'),await start(fixtures[1].server,'localhost'))
    stage='create-accounts'
    for(let game=0;game<2;game++){
      const before=await state()
      const made=await dispatch({type:'tab/create',name:'AS2 synthetic game',baseUrl:origins[game]})
      const tab=made.tabs.find(t=>!before.tabs.some(old=>old.id===t.id))
      check(tab,'new game tab')
      tabs.push(tab.id)
      for(let n=0;n<2;n++){
        const next=await dispatch({type:'account/create',tabId:tab.id,name:'AS2 synthetic account'})
        const id=next.tabs.find(t=>t.id===tab.id)?.accountOrder.at(-1)
        check(id&&!accounts.includes(id),'distinct account identity')
        accounts.push(id)
        await dispatch({type:'account/setStatus',id,status:'running'})
        const wc=await waitView(id,origins[game])
        contents.push(wc)
        wc.session.webRequest.onBeforeRequest((details,callback)=>{
          let allowed=false
          try{allowed=origins.some(origin=>new URL(origin).origin===new URL(details.url).origin)}catch{/* deny */}
          callback({cancel:!allowed})
        })
        stage='login-'+(game*2+n+1)
        const result=await login(wc,values[game*2+n])
        check(result==='ok','synthetic login phase '+(['form','post','post-rejected','web-storage','indexed-db','cache-storage','worker','auth-request','auth-rejected'].includes(result)?result:'unknown'))
      }
    }
    stage='storage'
    check(new Set(contents.map(w=>w.session)).size===4,'four distinct partitions')
    check(fixtures.every(f=>f.logged.size===2&&f.authorized.size===2),'server-side positive controls')
    for(let i=0;i<4;i++){
      stage='storage-read-'+(i+1)
      check(await hasState(contents[i],values[i],true),'exact account storage')
      stage='cookie-read-'+(i+1)
      const jar=await contents[i].session.cookies.get({name:'as2sid'})
      check(jar.length===1&&jar[0].value===values[i].cookie&&jar[0].httpOnly,'exact HttpOnly account cookie')
      stage='negative-token-'+(i+1)
      const other=values[i^1].token
      check(await contents[i].executeJavaScript('fetch("/whoami",{headers:{Authorization:"Bearer "+'+JSON.stringify(other)+'}}).then(r=>r.status===401)'),'wrong account bearer rejected')
    }
    stage='active-output-privacy'
    const outputTab=(await dispatch({type:'tab/create',name:'Synthetic URL metadata',baseUrl:origins[0]+'?ref=public&token='+outputMarker})).activeTabId
    check(outputTab,'URL projection tab missing')
    tabs.push(outputTab)
    await dispatch({type:'account/create',tabId:outputTab,name:'Synthetic closed account'})
    await verifyOutputPrivacy(shell,await state(),markers)
    await dispatch({type:'tab/delete',id:outputTab,wipeAccounts:true})
    stage='popup'
    contents[0].once('did-create-window',win=>{popup=win})
    check(await contents[0].executeJavaScript('window.open("/popup","_blank")!==null',true),'popup creation')
    await until(()=>!!popup&&!popup.isDestroyed()&&!popup.webContents.isLoadingMainFrame()&&popup.webContents.getURL()===origins[0]+'popup','popup loaded')
    check(popup,'popup missing')
    const child=popup.webContents
    check(child.session===contents[0].session&&await hasState(child,values[0],false),'popup retained only correct session')
    popup.destroy();popup=undefined
    stage='oauth-callback'
    const providerPath='/oauth-provider?state='+values[0].storage
    const callbackPath='/oauth-callback?code='+values[0].token+'&state='+values[0].storage
    fixtures[1].oauth.provider={path:providerPath,location:new URL(callbackPath,origins[0]).href,visits:0}
    fixtures[0].oauth.callback={path:callbackPath,cookie:values[0].cookie,visits:0}
    contents[0].once('did-create-window',win=>{popup=win})
    check(await contents[0].executeJavaScript('window.open('+JSON.stringify(new URL(providerPath,origins[1]).href)+',"_blank")!==null',true),'OAuth popup creation')
    await until(()=>!!popup&&!popup.isDestroyed()&&!popup.webContents.isLoadingMainFrame()&&popup.webContents.getURL()===origins[0]+'popup','OAuth callback loaded')
    const oauthPopup=popup as BrowserWindow|undefined
    check(oauthPopup&&fixtures[1].oauth.provider.visits===1&&fixtures[0].oauth.callback.visits===1,'OAuth redirect positive controls')
    check(oauthPopup.webContents.session===contents[0].session&&await hasState(oauthPopup.webContents,values[0],false),'OAuth callback partition')
    oauthPopup.destroy();popup=undefined
    for(let i=1;i<4;i++)check(await hasState(contents[i],values[i],true),'OAuth callback affected neighbor')
    stage='frame'
    await contents[0].executeJavaScript('(()=>{const f=document.createElement("iframe");f.id="as2-frame";f.src='+JSON.stringify(origins[1]+'frame')+';document.body.append(f)})()')
    await until(()=>contents[0].mainFrame.frames.some(f=>f.url===origins[1]+'frame'),'foreign origin frame')
    const frame=contents[0].mainFrame.frames.find(f=>f.url===origins[1]+'frame')
    check(frame&&await frame.executeJavaScript('(()=>{try{void parent.document;return false}catch(e){return e.name==="SecurityError"&&localStorage.getItem("as2-token")===null}})()'),'cross-origin storage boundary')
    await contents[0].executeJavaScript('document.getElementById("as2-frame").remove()')
    stage='reorder-navigation'
    await dispatch({type:'account/reorder',tabId:tabs[0],orderedIds:[accounts[1],accounts[0]]})
    const reordered=await state()
    check(reordered.tabs.find(t=>t.id===tabs[0])?.accountOrder.join(',')===[accounts[1],accounts[0]].join(','),'account order')
    await dispatch({type:'tab/activate',id:tabs[1]})
    await dispatch({type:'tab/activate',id:tabs[0]})
    check(contents.every((wc,i)=>liveViews().get(accounts[i])?.view.webContents===wc),'reorder or tab switch replaced a session')
    await contents[0].loadURL(origins[1])
    check(await contents[0].executeJavaScript('localStorage.getItem("as2-token")===null&&sessionStorage.getItem("as2-session")===null'),'foreign navigation storage')
    check(await contents[0].executeJavaScript('fetch("/whoami",{headers:{Authorization:"Bearer "+'+JSON.stringify(values[0].token)+'}}).then(r=>r.status===401)'),'foreign navigation auth')
    await contents[0].loadURL(origins[0])
    for(let i=0;i<4;i++)check(await hasState(contents[i],values[i],false),'reorder or navigation affected account')
    stage='reopen'
    await dispatch({type:'account/rename',id:accounts[0],name:'AS2 renamed'})
    await dispatch({type:'account/setStatus',id:accounts[0],status:'closed'})
    check(!liveViews().has(accounts[0]),'closed view removed')
    await dispatch({type:'account/setStatus',id:accounts[0],status:'running'})
    contents[0]=await waitView(accounts[0],origins[0])
    check(await hasState(contents[0],values[0],false),'close and reopen retains persistent state')
    stage='clear-session'
    contents[0].once('did-create-window',win=>{popup=win})
    check(await contents[0].executeJavaScript('window.open("/popup","_blank")!==null',true),'clear session popup')
    await until(()=>!!popup&&!popup.isDestroyed()&&!popup.webContents.isLoadingMainFrame()&&popup.webContents.getURL()===origins[0]+'popup','clear popup loaded')
    const popupBeforeClear=popup as BrowserWindow|undefined
    check(popupBeforeClear,'clear popup missing')
    const oldContents=contents[0]
    check(await scheduleWorkerWrite(contents[1],values[1].storage),'worker positive schedule')
    await until(()=>contents[1].executeJavaScript('(async()=>{const c=await caches.open("as2-late");const r=await c.match("/late");return !!r&&await r.text()==='+JSON.stringify(values[1].storage)+'})()'),'worker positive write')
    check(await scheduleWorkerWrite(oldContents,values[0].storage),'stale worker scheduled')
    stage='in-flight-network'
    const startLate=(wc:WebContents)=>wc.executeJavaScript('(()=>{void fetch("/slow-write").then(r=>r.text()).then(v=>localStorage.setItem("as2-late-network",v)).catch(()=>{});return true})()')
    check(await startLate(contents[1]),'neighbor network request start')
    await until(()=>fixtures[0].pending.has(values[1]),'neighbor network request reached server')
    check(fixtures[0].release(values[1]),'neighbor response released')
    await until(()=>contents[1].executeJavaScript('localStorage.getItem("as2-late-network")==='+JSON.stringify(values[1].storage)),'neighbor network write')
    check(await startLate(oldContents),'target network request start')
    await until(()=>fixtures[0].pending.has(values[0]),'target network request reached server')
    await shell.executeJavaScript('window.idleproject.clearSession('+JSON.stringify(accounts[0])+')')
    fixtures[0].release(values[0])
    check(popupBeforeClear.isDestroyed(),'clear session left authenticated popup alive')
    popup=undefined
    contents[0]=await waitView(accounts[0],origins[0])
    check(oldContents.isDestroyed(),'clear session left stale game renderer alive')
    await new Promise(resolve=>setTimeout(resolve,1300))
    check(await hasNoSession(contents[0],values[0]),'clear session retained authentication or stale worker/network data')
    for(let i=1;i<4;i++)check(await hasState(contents[i],values[i],true),'clear session affected neighbor')
    check(await login(contents[0],values[0])==='ok','fresh login after clear')
    stage='cleanup-failure-retry'
    const failureSession=contents[0].session
    const clearStorage=failureSession.clearStorageData
    let attempts=0
    try{
      failureSession.clearStorageData=async()=>{attempts++;throw Error('Synthetic cleanup failure')}
      const failed=await shell.executeJavaScript('window.idleproject.clearSession('+JSON.stringify(accounts[0])+').then(()=>false,()=>true)')
      check(failed&&attempts===1,'clear acknowledged failure or injection missed')
      check((await state()).accounts[accounts[0]]?.status==='closed'&&!liveViews().has(accounts[0]),'failed clear did not remain closed')
      check(pendingSessionClears().includes(accounts[0]),'failed clear lost durable intent')
      const attempted=await dispatch({type:'account/setStatus',id:accounts[0],status:'running'})
      check(attempted.accounts[accounts[0]]?.status==='closed'&&!liveViews().has(accounts[0]),'failed clear could reopen')
      for(let i=1;i<4;i++)check(await hasState(contents[i],values[i],true),'failed clear affected neighbor')
    }finally{failureSession.clearStorageData=clearStorage}
    await shell.executeJavaScript('window.idleproject.clearSession('+JSON.stringify(accounts[0])+')')
    check(!pendingSessionClears().includes(accounts[0]),'retry did not complete intent')
    await dispatch({type:'account/setStatus',id:accounts[0],status:'running'})
    contents[0]=await waitView(accounts[0],origins[0])
    check(await hasNoSession(contents[0],values[0]),'retry retained authentication')
    check(await login(contents[0],values[0])==='ok','login after retry')
    stage='delete-account'
    const removedSession=contents[0].session
    await dispatch({type:'account/delete',id:accounts[0]})
    check(!liveViews().has(accounts[0])&&!(await state()).accounts[accounts[0]],'account metadata or renderer survived')
    await inspectRemoved(removedSession,origins[0],values[0])
    for(let i=1;i<4;i++)check(await hasState(contents[i],values[i],true),'account delete affected neighbor')
    stage='delete-tab'
    const removed=[contents[2].session,contents[3].session]
    await dispatch({type:'tab/delete',id:tabs[1],wipeAccounts:true})
    check(!(await state()).accounts[accounts[2]]&&!(await state()).accounts[accounts[3]],'tab deletion retained accounts')
    for(let i=0;i<removed.length;i++)await inspectRemoved(removed[i],origins[1],values[i+2])
    check(await hasState(contents[1],values[1],true),'tab delete affected other game')
    stage='projection'
    check(!scanPrivacyMarkers([{id:'workspace',content:markers[0]}],markers).ok,'detector positive control')
    await flushDiagnostics()
    const diagnostics=await readFile(join(app.getPath('userData'),'diagnostics','events.jsonl'))
    check(scanPrivacyMarkers([{id:'workspace',content:JSON.stringify(await state())},{id:'diagnostics',content:diagnostics}],markers).ok,'workspace IPC or diagnostics marker')

  } catch(error) {
    console.error('AS2 fixture failure stage: '+stage)
    // Do not propagate renderer/network exceptions: they may contain synthetic secrets.
    failure=new Error(error instanceof FixtureFailure?error.message:'AS2 fixture infrastructure error at '+stage)
  } finally {
    if(popup&&!popup.isDestroyed())popup.destroy()
    try{
      for(const id of tabs)if((await state()).tabs.some(t=>t.id===id))await dispatch({type:'tab/delete',id,wipeAccounts:true})
    }catch{if(!failure)console.error('AS2 fixture failure stage: cleanup');failure??=new Error('AS2 fixture cleanup incomplete')}
    finally{for(const f of fixtures){f.server.closeAllConnections();f.server.close()}}
  }
  if(failure)throw failure
  console.log(JSON.stringify({schemaVersion:1,suite:'account-privacy-fixture',platform:process.platform,arch:process.arch,version:app.getVersion(),electronVersion:process.versions.electron,durationMs:Date.now()-started,ok:true,checks:['login','four-partitions','http-only','storage','service-worker','stale-worker','popup-frame','oauth-callback','reorder-navigation','close-reopen','active-output-privacy','clear-session','in-flight-network','cleanup-failure-retry','delete-account','delete-tab','scanner-control','workspace-ipc-diagnostics']}))
}
