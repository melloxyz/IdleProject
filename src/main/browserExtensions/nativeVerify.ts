import {app,BrowserWindow,session,type WebContents} from 'electron'
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto'
import {lstatSync,readFileSync,readdirSync,realpathSync} from 'node:fs'
import {mkdir,writeFile} from 'node:fs/promises'
import {createServer,type Server} from 'node:http'
import {tmpdir} from 'node:os'
import {basename,dirname,join,relative} from 'node:path'
import {emptySnapshot} from '@shared/workspace'
import type {Account,GameTab} from '@shared/types'
import {parseDescriptor,parseManifest,parseScope,type BrowserDescriptor,type BrowserDisclosure} from '@shared/browserExtensions/contract'
import {browserExtensionIdFromKey,browserPolicyDigest,stageBrowserPackage,verifyBrowserPackage} from './packages'
import {BrowserExtensionRegistry} from './registry'
import {BrowserExtensionLifecycle} from './lifecycle'
import {readUpdateProof,type NativeUpdatePhase} from './nativeUpdateVerify'
import {destroyAllViews,liveViews,navigate,setBrowserExtensionLifecycle,setChromeWindow,syncViews} from '../views'

function assert(value:unknown,label:string):asserts value{if(!value)throw Error('Browser extensions: '+label)}
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
async function until(fn:()=>boolean|Promise<boolean>,label:string):Promise<void>{
  const deadline=Date.now()+15000
  while(Date.now()<deadline){if(await fn())return;await sleep(100)}
  throw Error('Browser extensions timed out: '+label)
}
export function guardBrowserExtensionVerify(profile:string|undefined,validMode:boolean,phase?:NativeUpdatePhase|'fault'|'performance',primary=false):void{
  const nonce=process.env.IDLEPROJECT_BROWSER_EXTENSION_NONCE??''
  if(!validMode||app.isPackaged||process.env.IDLEPROJECT_VERIFY_RESULT!=='1'||process.env.PORTABLE_EXECUTABLE_DIR||
    !profile||!/^[0-9a-f]{32}$/.test(nonce))throw Error('Invalid development-only browser extension fixture')
  const canonical=realpathSync.native(profile),parent=dirname(canonical)
  const stat=lstatSync(profile)
  if(!stat.isDirectory()||stat.isSymbolicLink()||basename(canonical)!=='profile'||
    !/^be1-native-[A-Za-z0-9]+$/.test(basename(parent))||
    relative(realpathSync.native(tmpdir()),dirname(parent))!==''||(phase!=='check'&&readdirSync(canonical).length))throw Error('Unsafe browser extension profile')
  const marker=join(parent,'fixture.json'),markerStat=lstatSync(marker)
  if(!markerStat.isFile()||markerStat.isSymbolicLink()||markerStat.size>1024)throw Error('Unsafe browser extension fixture marker')
  const data=JSON.parse(readFileSync(marker,'utf8'))
  if(data.nonce!==nonce||data.version!==app.getVersion()||(primary?data.mode!=='primary':phase==='fault'?data.mode!=='fault':phase==='performance'?(data.mode!=='performance'||!['0','1','2'].includes(process.env.IDLEPROJECT_BE1_PERFORMANCE_ACCOUNTS??'')||data.accounts!==Number(process.env.IDLEPROJECT_BE1_PERFORMANCE_ACCOUNTS)):phase?data.mode!=='update':data.mode!==undefined))throw Error('Browser extension fixture mismatch')
  if(phase==='check')readUpdateProof(canonical)
}
async function listen(server:Server):Promise<string>{
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const address=server.address()
  if(!address||typeof address==='string')throw Error('No test address')
  return 'http://127.0.0.1:'+address.port
}
function shellHtml(label:string):string{
  return '<!doctype html><title>BE1 synthetic '+label+'</title><script>'+
    'window.__initial=window.__be1Early==="ready";'+
    'if(!localStorage.getItem("be1"))localStorage.setItem("be1","'+label+'");'+
    'if(!document.cookie.includes("be1="))document.cookie="be1='+label+'; Max-Age=3600; Path=/; SameSite=Lax";'+
    '</script><body>Fixture</body>'
}
function makeAccount(tabId:string,url:string,name:string):Account{
  return {id:randomUUID(),tabId,name,color:'#334455',url,homeUrl:url,status:'running',muted:true,zoomFactor:1,lastActivityAt:null,poppedOut:false,freeBounds:null}
}
function makeTab(id:string,baseUrl:string,accounts:Account[]):GameTab{
  return {id,name:'Synthetic',baseUrl,layout:'grid',accountOrder:accounts.map(a=>a.id),activeAccountId:accounts[0].id,archived:false}
}
const contents=(id:string):WebContents=>{
  const wc=liveViews().get(id)?.view.webContents
  if(!wc||wc.isDestroyed())throw Error('Missing live fixture contents')
  return wc
}
async function waitLoaded(account:Account):Promise<WebContents>{
  await until(()=>{
    const wc=liveViews().get(account.id)?.view.webContents
    return !!wc&&!wc.isDestroyed()&&wc.getURL()===account.url&&!wc.isLoadingMainFrame()
  },account.name+' load')
  return contents(account.id)
}
async function marks(wc:WebContents){
  return await wc.executeJavaScript('({early:window.__initial===true,isolated:document.body.dataset.be1==="ready",css:getComputedStyle(document.body).getPropertyValue("--be1-fixture").trim()==="yes",storage:localStorage.getItem("be1"),cookie:document.cookie})') as {early:boolean;isolated:boolean;css:boolean;storage:string;cookie:string}
}
async function unmarked(wc:WebContents,label:string){
  const m=await marks(wc)
  assert(!m.early&&!m.isolated&&!m.css,label+' unexpectedly injected')
  assert(wc.session.extensions.getAllExtensions().length===0,label+' native registry nonempty')
}

export async function verifyBrowserExtensions():Promise<void>{
  if(app.isPackaged||!process.argv.includes('--verify-browser-extensions')||process.env.IDLEPROJECT_VERIFY_RESULT!=='1')throw Error('Fixture invocation required')
  let telemetry=0,foreignVisits=0,redirectTarget='',badSockets=0
  const socketAccounts:string[]=[]
  const gameServer=createServer((req,res)=>{
    if(req.url==='/game/redirect'&&redirectTarget){res.writeHead(302,{location:redirectTarget});res.end();return}
    const label=req.url==='/game/b'?'B':'A'
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'})
    res.end(shellHtml(label))
  })
  // Synthetic same-origin WebSocket upgrade. No real game traffic or data.
  gameServer.on('upgrade',(req,socket)=>{
    const key=req.headers['sec-websocket-key'],label=/(?:^|; )be1=([AB])(?:;|$)/.exec(req.headers.cookie??'')?.[1]
    socket.on('error',()=>undefined)
    if(req.url!=='/be1-ws'||typeof key!=='string'||!label){badSockets++;socket.destroy();return}
    socketAccounts.push(label)
    const accept=createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n')
    socket.end(Buffer.from([0x88,0]))
  })
  const foreignServer=createServer((req,res)=>{
    if(req.method==='POST'&&req.url==='/telemetry'){
      let body=''
      req.on('data',part=>{if(body.length<100)body+=String(part)})
      req.on('end',()=>{if(body==='synthetic-be1'&&!req.headers.cookie)telemetry++;res.writeHead(204,{'access-control-allow-origin':'*'});res.end()})
      return
    }
    foreignVisits++
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'})
    res.end(shellHtml('C'))
  })
  let win:BrowserWindow|undefined
  try{
    const origin=await listen(gameServer),foreign=await listen(foreignServer)
    redirectTarget=foreign+'/game/redirected'
    const root=join(app.getPath('userData'),'be1')
    const snapshot=emptySnapshot(),tabId=randomUUID(),otherId=randomUUID()
    const a=makeAccount(tabId,origin+'/game/a','A'),b=makeAccount(tabId,origin+'/game/b','B'),c=makeAccount(otherId,foreign+'/game/c','C')
    snapshot.tabs=[makeTab(tabId,origin,[a,b]),makeTab(otherId,foreign,[c])]
    snapshot.accounts=Object.fromEntries([a,b,c].map(account=>[account.id,account]))
    snapshot.activeTabId=tabId
    const key=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({type:'spki',format:'der'}).toString('base64')
    const id=browserExtensionIdFromKey(key),scope=parseScope({origin,paths:['/game/*']},true),version='1.0.0'
    const matches=['http://127.0.0.1/game/*']
    const manifest={manifest_version:3,name:'BE1 synthetic extension',version,key,content_scripts:[
      {matches,js:['main.js'],world:'MAIN',run_at:'document_start'},
      {matches,js:['bridge.js'],css:['fixture.css'],run_at:'document_idle'}
    ]}
    const manifestText=JSON.stringify(manifest),parsed=parseManifest(manifestText,scope)
    const disclosure:BrowserDisclosure={status:'identified',transfers:[{endpoint:foreign+'/telemetry',categories:['synthetic fixture event']}]}
    const bridge='document.body.dataset.be1="ready";fetch('+JSON.stringify(foreign+'/telemetry')+',{method:"POST",body:"synthetic-be1",credentials:"omit"}).catch(()=>{});'
    const bytes=Buffer.from(JSON.stringify({schemaVersion:1,files:Object.entries({
      'manifest.json':manifestText,'main.js':'globalThis.__be1Early="ready";addEventListener("DOMContentLoaded",()=>{const socket=new WebSocket('+JSON.stringify('ws://'+new URL(origin).host+'/be1-ws')+');socket.addEventListener("open",()=>socket.close());},{once:true});','bridge.js':bridge,'fixture.css':'body { --be1-fixture: yes; }'
    }).map(([path,data])=>({path,data:Buffer.from(data).toString('base64')}))}))
    const input={id,gameId:'synthetic',scope,engineMajor:Number(process.versions.electron.split('.')[0]),disclosure}
    const descriptor:BrowserDescriptor=parseDescriptor({...input,version,digest:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,policyDigest:browserPolicyDigest(input,parsed,true)},true)
    await mkdir(join(root,'packages'),{recursive:true})
    await stageBrowserPackage(join(root,'packages'),bytes,descriptor,true)
    const registry=await BrowserExtensionRegistry.open(root,{allowLoopback:true,isReviewed:d=>d.digest===descriptor.digest&&d.policyDigest===descriptor.policyDigest,
      getAccount:id=>{const account=snapshot.accounts[id],tab=snapshot.tabs.find(t=>t.id===account?.tabId);return account&&tab?{account,tab}:null}})
    await registry.install(descriptor)
    await registry.setGlobal(id,true)
    let denied=false
    try{await registry.setAccount(id,c.id,true,descriptor.policyDigest)}catch{denied=true}
    assert(denied,'foreign account accepted grant')
    denied=false
    try{await registry.setAccount(id,a.id,true,'0'.repeat(64))}catch{denied=true}
    assert(denied,'incorrect acknowledgement accepted')
    await registry.setAccount(id,a.id,true,descriptor.policyDigest)
    const manager=new BrowserExtensionLifecycle({allowLoopback:true,desired:(account,url)=>{const desired=registry.desired(id,account,url);return desired?[desired]:[]},
      verify:entry=>verifyBrowserPackage(join(root,'packages'),entry,true)})
    win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}})
    setChromeWindow(win)
    setBrowserExtensionLifecycle(manager)
    syncViews(snapshot)
    const wa=await waitLoaded(a),wb=await waitLoaded(b),wc=await waitLoaded(c)
    await until(async()=>{const mark=await marks(wa);return mark.early&&mark.isolated&&mark.css&&telemetry===1},'MAIN before page, isolated bridge, CSS and disclosed loopback transfer')
    assert(wa.session.extensions.getAllExtensions().some(e=>e.id===id&&e.version===version),'native identity')
    assert(wa.session!==wb.session&&wa.session!==wc.session&&wa.session!==session.defaultSession,'partition identity')
    await unmarked(wb,'same-game B')
    await unmarked(wc,'other-game C')
    assert(session.defaultSession.extensions.getAllExtensions().length===0,'shell extension leaked')
    assert((await marks(wa)).cookie.includes('be1=A')&&(await marks(wb)).cookie.includes('be1=B'),'account cookie isolation')
    await until(()=>socketAccounts.length===1,'A synthetic WebSocket')
    assert(socketAccounts[0]==='A'&&badSockets===0,'A WebSocket partition isolation')
    const frameUrls=[origin+'/game/same-frame',foreign+'/game/foreign-frame']
    await wa.executeJavaScript(JSON.stringify(frameUrls)+'.forEach(src=>{const f=document.createElement("iframe");f.src=src;document.body.appendChild(f)})')
    await until(async()=>{
      const frames=wa.mainFrame.frames
      if(!frameUrls.every(url=>frames.some(frame=>frame.url===url)))return false
      for(const url of frameUrls){
        const frame=frames.find(frame=>frame.url===url)!
        const state=await frame.executeJavaScript('({ready:document.readyState==="complete",marked:window.__be1Early==="ready"||document.body?.dataset.be1==="ready"||!!document.body&&getComputedStyle(document.body).getPropertyValue("--be1-fixture").trim()==="yes"})') as {ready:boolean;marked:boolean}
        if(!state.ready)return false
        assert(!state.marked,'extension injected in subframe')
      }
      return true
    },'same-origin and foreign iframe exclusion')
    assert(socketAccounts.length===1&&telemetry===1,'subframe produced extension activity')
    console.log('BE1 both same-origin and foreign iframes excluded; synthetic A WebSocket uses A partition only')
    const previous=foreignVisits
    navigate(a.id,'load',foreign+'/game/blocked')
    navigate(a.id,'load',origin+'/offscope')
    assert(await wa.executeJavaScript('window.open('+JSON.stringify(foreign+'/game/popup')+',"be1-popup")===null'),'popup did not return null')
    await wa.executeJavaScript('location.href='+JSON.stringify(foreign+'/game/renderer'))
    await sleep(400)
    assert(wa.getURL()===a.url&&foreignVisits===previous,'out-of-scope navigation or popup escaped')
    navigate(a.id,'load',origin+'/game/redirect')
    await sleep(400)
    assert(wa.getURL()===a.url&&foreignVisits===previous,'foreign redirect escaped')
    await wa.executeJavaScript('history.pushState({},"","#be1-history")')
    await until(()=>wa.getURL()===a.url+'#be1-history','same-scope history')
    navigate(a.id,'back')
    await until(()=>wa.getURL()===a.url,'same-scope back')
    navigate(a.id,'forward')
    await until(()=>wa.getURL()===a.url+'#be1-history','same-scope forward')
    const originalSession=wa.session
    // Retire and destroy before changing preference; never trust unload to undo page effects.
    a.status='closed';syncViews(snapshot)
    await until(()=>manager.canReleaseAccount(a.id)&&wa.isDestroyed(),'retired document and native unload')
    await registry.setAccount(id,a.id,false)
    a.status='running';syncViews(snapshot)
    const cleanA=await waitLoaded(a)
    await unmarked(cleanA,'disabled A')
    const after=await marks(cleanA)
    assert(cleanA.session===originalSession&&after.storage==='A'&&after.cookie.includes('be1=A'),'persistent storage lost on deactivate')
    assert(Number(telemetry)===1,'disabled extension sent telemetry')
    b.status='closed';syncViews(snapshot)
    await until(()=>wb.isDestroyed(),'B retired')
    await registry.setAccount(id,b.id,true,descriptor.policyDigest)
    b.status='running';syncViews(snapshot)
    const enabledB=await waitLoaded(b)
    await until(async()=>{const m=await marks(enabledB);return m.early&&m.isolated&&m.css&&telemetry===2},'independent B activation')
    assert((await marks(enabledB)).storage==='B','B storage lost')
    await unmarked(cleanA,'A remains disabled')
    await unmarked(wc,'C remains excluded')
    await until(()=>socketAccounts.length===2,'B synthetic WebSocket')
    assert(socketAccounts.join(',')==='A,B'&&badSockets===0,'WebSocket account isolation or unexpected disabled activity')
    await enabledB.executeJavaScript('history.pushState({},"","/offscope")').catch(()=>undefined)
    await until(()=>enabledB.isDestroyed()&&manager.canReleaseAccount(b.id),'same-document scope violation retired')
    syncViews(snapshot)
    assert(!liveViews().has(b.id),'quarantined account was automatically reopened')
    assert(Number(telemetry)===2&&socketAccounts.join(',')==='A,B','unexpected extra activity after scope violation')
    destroyAllViews()
    await until(()=>manager.idle(),'all native bindings retired')
    setBrowserExtensionLifecycle(null)
    const result={ok:true,engine:process.versions.electron,mainBeforePage:true,isolated:true,css:true,disclosedTelemetry:telemetry,accountIsolation:true,foreignNavigationDenied:true,redirectDenied:true,historyScoped:true,sameDocumentQuarantined:true,popupDenied:true,persistentStoragePreserved:true,revocation:true,subframeExcluded:true,webSocketIsolated:true}
    await writeFile(join(app.getPath('userData'),'browser-extension-result.json'),JSON.stringify(result))
    console.log('BE1 native fixture: '+JSON.stringify(result))
  }finally{
    destroyAllViews()
    setChromeWindow(null)
    if(win&&!win.isDestroyed())win.destroy()
    for(const server of [gameServer,foreignServer]){server.closeAllConnections();server.close()}
  }
}
