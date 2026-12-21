import {app,BrowserWindow,session,type WebContents} from 'electron'
import {createHash,createPublicKey,generateKeyPairSync,randomUUID,sign,type KeyObject} from 'node:crypto'
import {existsSync,lstatSync,readFileSync} from 'node:fs'
import {writeFile} from 'node:fs/promises'
import {createServer,type Server} from 'node:http'
import {dirname,join} from 'node:path'
import {emptySnapshot} from '@shared/workspace'
import {isBrowserAccountId,parseManifest,parseScope,type BrowserDescriptor,type BrowserDisclosure} from '@shared/browserExtensions/contract'
import type {Account} from '@shared/types'
import {browserExtensionIdFromKey,browserPolicyDigest} from './packages'
import {BrowserExtensionCoordinator} from './coordinator'
import {destroyAllViews,flushAll,liveViews,navigate,retireBrowserExtensionDocument,prepareBrowserPreferenceReopen,setBrowserExtensionLifecycle,setChromeWindow,syncViews} from '../views'
import type {ReviewedRelease} from './updateTrust'

export type NativeUpdatePhase='seed'|'check'
type Proof={nonce:string;version:string;port:number;tabId:string;a:string;b:string;id:string;publicKey:string;feed:string;bundle:string}
const nonce=()=>process.env.IDLEPROJECT_BROWSER_EXTENSION_NONCE??''
const domain='IdleProject-BrowserExtensions/index/v1\0'
function assert(value:unknown,label:string):asserts value{if(!value)throw Error('BE1 update fixture: '+label)}
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
async function until(fn:()=>boolean|Promise<boolean>,label:string){
  const end=Date.now()+15000
  while(Date.now()<end){if(await fn())return;await sleep(100)}
  throw Error('BE1 update timed out: '+label)
}
export function readUpdateProof(profile:string):Proof{
  const path=join(dirname(profile),'update-seed.json'),stat=lstatSync(path)
  assert(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<128*1024,'invalid proof file')
  const p=JSON.parse(readFileSync(path,'utf8')) as Proof
  assert(p.nonce===nonce()&&p.version===app.getVersion()&&Number.isInteger(p.port)&&p.port>1024&&p.port<=65535&&
    isBrowserAccountId(p.a)&&isBrowserAccountId(p.b)&&p.a!==p.b&&isBrowserAccountId(p.tabId)&&/^[a-p]{32}$/.test(p.id)&&
    typeof p.publicKey==='string'&&typeof p.feed==='string'&&typeof p.bundle==='string','invalid seed proof')
  return p
}
async function listen(server:Server,port:number):Promise<number>{
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)})
  const address=server.address()
  assert(address&&typeof address!=='string','loopback address')
  return address.port
}
export function signed(releases:ReviewedRelease[],revision:number,key:KeyObject,now=Math.floor(Date.now()/1000)):Buffer{
  const payload=Buffer.from(JSON.stringify({schemaVersion:1,revision,issuedAt:now,expiresAt:now+86400,releases,revokedDigests:[]}))
  return Buffer.from(JSON.stringify({schemaVersion:1,index:payload.toString('base64'),signature:sign(null,Buffer.concat([Buffer.from(domain),payload]),key).toString('base64')}))
}
export function pkg(origin:string,key:string,version:string,rollbackDigest:string|null){
  const scope=parseScope({origin,paths:['/game/*']},true),id=browserExtensionIdFromKey(key)
  const manifest={manifest_version:3,name:'Original BE1 version fixture',key,version,permissions:['storage'],content_scripts:[
    {matches:[new URL(origin).protocol+'//'+new URL(origin).hostname+'/game/*'],js:['fixture.js'],run_at:'document_idle'}
  ]}
  const script='(async()=>{const label=location.pathname.endsWith("/a")?"A":"B";const data=await chrome.storage.local.get("be1");document.body.dataset.previous=data.be1??"";if(!data.be1)await chrome.storage.local.set({be1:label});document.body.dataset.extensionVersion='+JSON.stringify(version)+';})().catch(()=>document.body.dataset.error="storage");'
  const manifestText=JSON.stringify(manifest),data=Buffer.from(JSON.stringify({schemaVersion:1,files:Object.entries({'manifest.json':manifestText,'fixture.js':script}).map(([path,text])=>({path,data:Buffer.from(text).toString('base64')}))}))
  const disclosure:BrowserDisclosure={status:'none-identified',transfers:[]}
  const input={id,gameId:'synthetic-update',scope,engineMajor:Number(process.versions.electron.split('.')[0]),disclosure}
  const descriptor:BrowserDescriptor={...input,version,digest:createHash('sha256').update(data).digest('hex'),bytes:data.length,policyDigest:browserPolicyDigest(input,parseManifest(manifestText,scope),true)}
  return {data,release:{descriptor,rollbackDigest}}
}
function account(id:string,tabId:string,origin:string,label:'A'|'B'):Account{
  const url=origin+'/game/'+label.toLowerCase()
  return {id,tabId,name:label,color:'#334455',url,homeUrl:url,status:'running',muted:true,zoomFactor:1,lastActivityAt:null,poppedOut:false,freeBounds:null}
}
async function waitView(a:Account,version:string,previous:string):Promise<WebContents>{
  await until(async()=>{
    const wc=liveViews().get(a.id)?.view.webContents
    if(!wc||wc.isDestroyed()||wc.getURL()!==a.url||wc.isLoadingMainFrame())return false
    return await wc.executeJavaScript('document.body?.dataset.extensionVersion==='+JSON.stringify(version)+'&&document.body.dataset.previous==='+JSON.stringify(previous))===true
  },a.name+' version '+version+' persistent extension data')
  const wc=liveViews().get(a.id)!.view.webContents
  assert(wc.session.extensions.getAllExtensions().length===1&&wc.session.extensions.getAllExtensions()[0].version===version,'native version mismatch')
  return wc
}
async function site(wc:WebContents,label:string,persisted:boolean){
  const value=await wc.executeJavaScript('({cookie:document.cookie.includes("be1='+label+'"),storage:localStorage.getItem("be1")==="'+label+'",prior:window.__persisted===true})') as {cookie:boolean;storage:boolean;prior:boolean}
  assert(value.cookie&&value.storage&&value.prior===persisted,'site data persistence')
}
export async function verifyBrowserExtensionUpdate(phase:NativeUpdatePhase):Promise<void>{
  const profile=app.getPath('userData'),root=join(profile,'be1-update'),prior=phase==='check'?readUpdateProof(profile):null
  let feed:Buffer=Buffer.alloc(0),bundle:Buffer=Buffer.alloc(0),packagePath='',requests=0,badRequest=false
  const server=createServer((req,res)=>{
    if(req.url==='/updates/index.json'||req.url===packagePath){
      if(req.method!=='GET'||req.headers.cookie||req.headers.authorization||req.headers.referer)badRequest=true
      requests++;const data=req.url==='/updates/index.json'?feed:bundle
      res.writeHead(200,{'content-type':'application/json','content-length':data.length});res.end(data);return
    }
    const label=req.url==='/game/b'?'B':'A'
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'})
    res.end('<!doctype html><title>Synthetic '+label+'</title><script>window.__persisted=localStorage.getItem("be1")==="'+label+'"&&document.cookie.includes("be1='+label+'");if(!localStorage.getItem("be1"))localStorage.setItem("be1","'+label+'");if(!document.cookie.includes("be1="))document.cookie="be1='+label+'; Max-Age=3600; Path=/; SameSite=Lax";</script><body>Fixture</body>')
  })
  let win:BrowserWindow|undefined,coordinator:BrowserExtensionCoordinator|null=null
  let clock=Math.floor(Date.now()/1000)
  try{
    const port=await listen(server,prior?.port??0),origin='http://127.0.0.1:'+port
    const tabId=prior?.tabId??randomUUID(),a=account(prior?.a??randomUUID(),tabId,origin,'A'),b=account(prior?.b??randomUUID(),tabId,origin,'B')
    const snapshot=emptySnapshot()
    snapshot.accounts={[a.id]:a,[b.id]:b};snapshot.tabs=[{id:tabId,name:'Synthetic update',baseUrl:origin,layout:'grid',accountOrder:[a.id,b.id],activeAccountId:a.id,archived:false}]
    snapshot.activeTabId=tabId
    let key:KeyObject,id:string,proof:Proof|undefined
    if(prior){
      key=createPublicKey({key:Buffer.from(prior.publicKey,'base64'),format:'der',type:'spki'});id=prior.id
      feed=Buffer.from(prior.feed,'base64');bundle=Buffer.from(prior.bundle,'base64')
      packagePath='/updates/packages/'+createHash('sha256').update(bundle).digest('hex')+'.json'
    }else{
      const signing=generateKeyPairSync('ed25519')
      key=signing.publicKey
      const manifestKey=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({type:'spki',format:'der'}).toString('base64')
      const one=pkg(origin,manifestKey,'1.0.0',null),two=pkg(origin,manifestKey,'1.1.0',one.release.descriptor.digest)
      id=one.release.descriptor.id
      feed=signed([one.release],1,signing.privateKey);bundle=one.data;packagePath='/updates/packages/'+one.release.descriptor.digest+'.json'
      proof={nonce:nonce(),version:app.getVersion(),port,tabId,a:a.id,b:b.id,id,publicKey:key.export({type:'spki',format:'der'}).toString('base64'),
        feed:signed([one.release,two.release],2,signing.privateKey).toString('base64'),bundle:two.data.toString('base64')}
    }
    coordinator=await BrowserExtensionCoordinator.open({root,updates:{source:{baseUrl:origin+'/updates/',key},engineMajor:Number(process.versions.electron.split('.')[0]),allowLoopback:true,now:()=>clock}},{
      getAccount:id=>{const account=snapshot.accounts[id],tab=snapshot.tabs.find(t=>t.id===account?.tabId);return account&&tab?{account,tab}:null},
      closeDocument:retireBrowserExtensionDocument,prepareReopen:binding=>prepareBrowserPreferenceReopen(binding,()=>true),onFatal:()=>{throw Error('Unexpected native coordinator fatal')}})
    assert(coordinator,'synthetic coordinator unavailable')
    const c=coordinator,manager=c.lifecycle
    if(phase==='seed'){
      assert((await c.command({kind:'checkUpdates'})).status==='ok','seed signed feed')
      const installed=await c.command({kind:'install',id})
      assert(installed.status==='ok'&&installed.entries[0]&&!installed.entries[0].globalEnabled,'install default off')
      const d=installed.entries[0].descriptor
      assert((await c.command({kind:'setGlobal',id,enabled:true})).status==='ok','global enable')
      for(const accountId of [a.id,b.id])assert((await c.command({kind:'setAccount',id,accountId,enabled:true,acknowledgedPolicyDigest:d.policyDigest})).status==='ok','individual grant')
    }else{
      const entry=(await c.command({kind:'list'})).entries[0]
      assert(entry?.descriptor.version==='1.0.0'&&entry.reviewed&&entry.grants.length===2,'cached signed feed and grants')
    }
    win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}})
    let injectedFailure=false,rejectedDocument:WebContents|undefined
    setChromeWindow(win);setBrowserExtensionLifecycle(manager,{
      needsBoundary:(accountId,url)=>c.needsBoundary(accountId,url),
      prepareBoundary:(binding,url)=>c.prepareBoundary(binding,url),
      canRecover:ticket=>c.canRecover(ticket),
      prepareView:(binding,url,ticket)=>{
        // Synthetic native fault after actual Electron registration/readiness,
        // never a production hook. Assert unloading and recreation of A only.
        if(phase==='check'&&binding.accountId===a.id&&!ticket&&!injectedFailure){
          const load=binding.runtime.load
          binding.runtime.load=async(path,descriptor,signal)=>{
            const loaded=await load(path,descriptor,signal)
            if(descriptor.version==='1.1.0'&&!injectedFailure){
              injectedFailure=true;rejectedDocument=binding.key as WebContents
              throw Error('Synthetic native post-registration rejection')
            }
            return loaded
          }
        }
        return c.prepareView(binding,url,ticket)
      }
    });syncViews(snapshot)
    const wa=await waitView(a,'1.0.0',prior?'A':''),wb=await waitView(b,'1.0.0',prior?'B':'')
    assert(wa.session!==wb.session&&session.defaultSession.extensions.getAllExtensions().length===0,'distinct partitions')
    const accountASession=wa.session,accountBSession=wb.session
    await site(wa,'A',!!prior);await site(wb,'B',!!prior)
    if(phase==='check'){
      const before=(await c.command({kind:'list'})).entries[0]
      c.start()
      await until(async()=>{const entry=(await c.command({kind:'list'})).entries[0];return entry?.stagedVersion==='1.1.0'&&entry.descriptor.digest===before.descriptor.digest},'scheduled staged update without promotion')
      assert(wa.session.extensions.getAllExtensions()[0].version==='1.0.0'&&wb.session.extensions.getAllExtensions()[0].version==='1.0.0','staging changed native view')
      a.status='closed';syncViews(snapshot);await until(()=>wa.isDestroyed()&&manager.canReleaseAccount(a.id),'A safe reopen')
      a.status='running';syncViews(snapshot)
      const recoveredA=await waitView(a,'1.0.0','A');await site(recoveredA,'A',true)
      assert(injectedFailure&&rejectedDocument&&rejectedDocument.isDestroyed()&&recoveredA!==rejectedDocument,'failed native document destroyed before rollback')
      assert(liveViews().get(b.id)?.view.webContents===wb&&wb.session.extensions.getAllExtensions()[0].version==='1.0.0','rollback changed neighboring B')
      console.log('BE1 signed last-good rollback after synthetic native post-registration failure; A new document, persistent site and extension storage, B unchanged')
      a.status='closed';syncViews(snapshot);await until(()=>recoveredA.isDestroyed()&&manager.canReleaseAccount(a.id),'A explicit latest retry')
      a.status='running';syncViews(snapshot)
      const updatedA=await waitView(a,'1.1.0','A');await site(updatedA,'A',true)
      assert(wb.session.extensions.getAllExtensions()[0].version==='1.0.0','B changed before natural reopen')
      let reloaded=false;wb.once('did-finish-load',()=>{reloaded=true})
      navigate(b.id,'reload');await until(()=>reloaded,'B reload pinned version');await waitView(b,'1.0.0','B')
      b.status='closed';syncViews(snapshot);await until(()=>wb.isDestroyed()&&manager.canReleaseAccount(b.id),'B safe reopen')
      b.status='running';syncViews(snapshot)
      const updatedB=await waitView(b,'1.1.0','B');await site(updatedB,'B',true)
      const promoted=(await c.command({kind:'list'})).entries[0]
      assert(promoted.descriptor.version==='1.1.0'&&promoted.descriptor.policyDigest===before.descriptor.policyDigest&&promoted.stagedVersion===null,'automatic natural boundary promotion')
      const oldCache=join(root,'packages',before.descriptor.digest)
      assert(existsSync(oldCache),'previous package prematurely removed')
      clock+=61
      assert((await c.command({kind:'checkUpdates'})).status==='ok','maintenance check')
      assert(!existsSync(oldCache)&&existsSync(join(root,'packages',promoted.descriptor.digest)),'only stale cached package removed')
      assert(liveViews().get(a.id)?.view.webContents===updatedA&&liveViews().get(b.id)?.view.webContents===updatedB,'cleanup changed active documents')
      console.log('BE1 owned stale package removed with both latest native documents active')
      a.poppedOut=true;syncViews(snapshot)
      assert(liveViews().get(a.id)?.poppedOut,'active A pop-out')
      const pending=c.command({kind:'setAccount',id,accountId:a.id,enabled:false})
      // The real coordinator must retire A before awaiting preference persistence.
      assert(!liveViews().has(a.id)&&liveViews().get(b.id)?.view.webContents===updatedB,'targeted synchronous retirement')
      assert((await pending).status==='ok','durable account disable');await until(()=>updatedA.isDestroyed()&&manager.canReleaseAccount(a.id),'A revoked native document')
      assert(updatedB.session.extensions.getAllExtensions()[0].version==='1.1.0','unrelated native B lost extension')
      await until(()=>{const wc=liveViews().get(a.id)?.view.webContents;return !!wc&&!wc.isDestroyed()&&wc.getURL()===a.url&&!wc.isLoadingMainFrame()},'A automatic plain reopen')
      assert(liveViews().get(a.id)?.poppedOut,'A pop-out intent preserved')
      a.poppedOut=false;syncViews(snapshot);assert(!liveViews().get(a.id)?.poppedOut,'A pop-in after automatic reopen')
      const plainA=liveViews().get(a.id)!.view.webContents
      assert(plainA.session.extensions.getAllExtensions().length===0,'revoked A retained extension')
      await site(plainA,'A',true)
      await waitView(b,'1.1.0','B')
      assert(liveViews().get(b.id)?.view.webContents===updatedB,'B unchanged by ordinary preference reopen')
      console.log('BE1 coordinator scheduled signed staging, natural reopen, targeted native revocation before durable await; neighboring B remains active')
      console.log('BE1 voluntary disable automatically reopens exact A after durable settlement; pop-out/pop-in and storage preserved')
      // OAuth-shaped local popup: never a real login, no credential entry.
      const opened:BrowserWindow[]=[]
      plainA.once('did-create-window',popup=>opened.push(popup))
      const authUrl=origin+'/auth/fixture'
      assert(await plainA.executeJavaScript('window.open('+JSON.stringify(authUrl)+',"synthetic-auth")!==null'),'plain A popup denied')
      await until(()=>!!opened[0]&&!opened[0].isDestroyed()&&opened[0].webContents.getURL()===authUrl&&!opened[0].webContents.isLoadingMainFrame(),'synthetic auth popup after disable')
      const popup=opened[0]
      assert(popup.webContents.session===plainA.session&&popup.webContents.session!==updatedB.session&&popup.webContents.session.extensions.getAllExtensions().length===0,'auth popup partition or extension leak')
      await site(popup.webContents,'A',true)
      popup.destroy()
      console.log('BE1 synthetic auth popup restored after disable, exact A session, no extension')
      const natural=async(account:Account,old:WebContents)=>{
        account.status='closed';syncViews(snapshot);await until(()=>old.isDestroyed()&&manager.canReleaseAccount(account.id),'explicit natural reopen')
        account.status='running';syncViews(snapshot)
        return waitView(account,'1.1.0',account.name)
      }
      const plain=async(account:Account,old:WebContents)=>{
        await until(()=>{const wc=liveViews().get(account.id)?.view.webContents;return old.isDestroyed()&&!!wc&&!wc.isDestroyed()&&wc.getURL()===account.url&&!wc.isLoadingMainFrame()},'durable plain preference reopen')
        const wc=liveViews().get(account.id)!.view.webContents
        assert(wc!==old&&wc.session===(account.id===a.id?accountASession:accountBSession)&&wc.session.extensions.getAllExtensions().length===0,'plain replacement partition')
        await site(wc,account.name,true);return wc
      }
      assert((await c.command({kind:'setAccount',id,accountId:a.id,enabled:true,acknowledgedPolicyDigest:promoted.descriptor.policyDigest})).status==='ok','A regrant')
      const activeA=await natural(a,plainA)
      const globalOff=c.command({kind:'setGlobal',id,enabled:false})
      assert(!liveViews().has(a.id)&&!liveViews().has(b.id),'global off must retire both synchronously')
      assert((await globalOff).status==='ok','global off durable')
      const globalA=await plain(a,activeA),globalB=await plain(b,updatedB)
      console.log('BE1 global disable automatically reopens both exact accounts with isolated persistent storage')
      assert((await c.command({kind:'setGlobal',id,enabled:true})).status==='ok','global reenable')
      const reenabledB=await natural(b,globalB)
      assert(liveViews().get(a.id)?.view.webContents===globalA&&globalA.session.extensions.getAllExtensions().length===0,'global enable must not change A document')
      const uninstall=c.command({kind:'uninstall',id})
      assert(!liveViews().has(b.id)&&liveViews().get(a.id)?.view.webContents===globalA,'uninstall only retires affected B')
      assert((await uninstall).status==='ok','durable uninstall')
      const uninstalledB=await plain(b,reenabledB)
      console.log('BE1 uninstall reopens only affected B; A remains same plain document')
      assert((await c.command({kind:'install',id})).status==='ok','reinstall from reviewed cache')
      assert((await c.command({kind:'setGlobal',id,enabled:true})).status==='ok','reinstall global enable')
      assert((await c.command({kind:'setAccount',id,accountId:b.id,enabled:true,acknowledgedPolicyDigest:promoted.descriptor.policyDigest})).status==='ok','reinstall B grant')
      const finalB=await natural(b,uninstalledB)
      await c.revokeAccount(b.id);await until(()=>finalB.isDestroyed()&&manager.canReleaseAccount(b.id),'B destructive revocation')
      syncViews(snapshot);assert(!liveViews().has(b.id)&&liveViews().get(a.id)?.view.webContents===globalA,'destructive revoke must not recreate')
      console.log('BE1 destructive revocation does not auto-reopen')
    }
    assert(requests===(phase==='check'?3:2)&&!badRequest,'anonymous exact feed and package requests')
    await flushAll()
    c.pause();destroyAllViews();await until(()=>manager.idle(),'all native update views retired');setBrowserExtensionLifecycle(null)
    if(proof)await writeFile(join(dirname(profile),'update-seed.json'),JSON.stringify(proof),{flag:'wx'})
    const result={ok:true,phase,engine:process.versions.electron,accountIsolation:true,persistentSite:true,persistentExtension:true,anonymousRequests:requests,version:phase==='seed'?'1.0.0':'1.1.0',independentReopen:phase==='check',signedRollback:phase==='check'&&injectedFailure,ownedCleanup:phase==='check',preferenceReopen:phase==='check',authPopup:phase==='check',globalUninstall:phase==='check'}
    await writeFile(join(profile,'browser-extension-update-'+phase+'.json'),JSON.stringify(result),{flag:'wx'})
    console.log('BE1 update native: '+JSON.stringify(result))
  }finally{
    try{coordinator?.pause()}finally{destroyAllViews();setChromeWindow(null);if(win&&!win.isDestroyed())win.destroy();server.closeAllConnections();server.close()}
  }
}
