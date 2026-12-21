import {app,BrowserWindow,session,type WebContents} from 'electron'
import {generateKeyPairSync,randomUUID} from 'node:crypto'
import {readFile,writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {join} from 'node:path'
import {emptySnapshot} from '@shared/workspace'
import {partitionForAccount} from '@shared/partition'
import type {Account} from '@shared/types'
import {pkg,signed} from './nativeUpdateVerify'
import {BrowserExtensionCoordinator} from './coordinator'
import type {BrowserViewBinding} from './lifecycle'
import {verifyBrowserPackage} from './packages'
import {destroyAllViews,flushAll,liveViews,retireBrowserExtensionDocument,setBrowserExtensionLifecycle,setChromeWindow,syncViews} from '../views'

function assert(value:unknown,label:string):asserts value{if(!value)throw Error('BE1 native faults: '+label)}
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
async function until(fn:()=>boolean|Promise<boolean>,label:string){
  const deadline=performance.now()+15000
  while(performance.now()<deadline){if(await fn())return;await sleep(50)}
  throw Error('BE1 native faults timed out: '+label)
}
function barrier(){let release!:()=>void;const promise=new Promise<void>(resolve=>{release=resolve});return {promise,release}}
type Mode='none'|'reject'|'tamper'|'late'|'hold'|'unload'
const makeAccount=(tabId:string,origin:string,name:'A'|'B'):Account=>{
  const url=origin+'/game/'+name.toLowerCase()
  return {id:randomUUID(),tabId,name,url,homeUrl:url,color:'#334455',status:'running',muted:true,zoomFactor:1,lastActivityAt:null,poppedOut:false,freeBounds:null}
}
/** Development-only injected native boundary faults, no external extension,
 * no credentials or real game. Actual Electron registration and removal. */
export async function verifyBrowserExtensionFaults():Promise<void>{
  assert(!app.isPackaged&&process.argv.includes('--verify-browser-extensions-update-fault')&&process.env.IDLEPROJECT_VERIFY_RESULT==='1','fixture invocation')
  let clock=Math.floor(Date.now()/1000),feed:Buffer=Buffer.alloc(0),requests=0,badRequest=false,visitsA=0
  const packages=new Map<string,Buffer>()
  const server=createServer((req,res)=>{
    if(req.url?.startsWith('/updates/')){
      requests++
      if(req.method!=='GET'||req.headers.cookie||req.headers.authorization||req.headers.referer)badRequest=true
      const data=req.url==='/updates/index.json'?feed:packages.get(req.url)
      if(!data){res.writeHead(404);res.end();return}
      res.writeHead(200,{'content-length':data.length,'content-type':'application/json'});res.end(data);return
    }
    const label=req.url==='/game/b'?'B':'A'
    if(req.url==='/game/a')visitsA++
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'})
    res.end('<!doctype html><title>Synthetic '+label+'</title><script>window.__persisted=localStorage.getItem("be1")==="'+label+'"&&document.cookie.includes("be1='+label+'");if(!localStorage.getItem("be1"))localStorage.setItem("be1","'+label+'");if(!document.cookie.includes("be1="))document.cookie="be1='+label+'; Max-Age=3600; Path=/; SameSite=Lax";</script><body>Fixture</body>')
  })
  let coordinator:BrowserExtensionCoordinator|null=null,win:BrowserWindow|undefined,gate:ReturnType<typeof barrier>|undefined
  let mode:Mode='none',removeFails=true
  const seen:{mode:Mode;version:string}[]=[]
  const observed:{late?:BrowserViewBinding;lateSignal?:AbortSignal;lateRegistered?:boolean;hold?:BrowserViewBinding;unload?:BrowserViewBinding;lastResult?:string}={}
  try{
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
    const address=server.address();assert(address&&typeof address!=='string','loopback server')
    const origin='http://127.0.0.1:'+address.port
    const signing=generateKeyPairSync('ed25519')
    const key=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({type:'spki',format:'der'}).toString('base64')
    const one=pkg(origin,key,'1.0.0',null),two=pkg(origin,key,'1.1.0',null),d1=one.release.descriptor,d2=two.release.descriptor,id=d1.id
    for(const p of [one,two])packages.set('/updates/packages/'+p.release.descriptor.digest+'.json',p.data)
    feed=signed([one.release],1,signing.privateKey,clock)
    const root=join(app.getPath('userData'),'be1-fault'),tabId=randomUUID(),a=makeAccount(tabId,origin,'A'),b=makeAccount(tabId,origin,'B')
    const snapshot=emptySnapshot()
    snapshot.accounts={[a.id]:a,[b.id]:b};snapshot.tabs=[{id:tabId,name:'Synthetic native faults',baseUrl:origin,layout:'grid',accountOrder:[a.id,b.id],activeAccountId:a.id,archived:false}]
    snapshot.activeTabId=tabId
    const as=session.fromPartition(partitionForAccount(a.id)),bs=session.fromPartition(partitionForAccount(b.id))
    coordinator=await BrowserExtensionCoordinator.open({root,updates:{source:{baseUrl:origin+'/updates/',key:signing.publicKey},engineMajor:d1.engineMajor,allowLoopback:true,now:()=>clock}},{
      getAccount:accountId=>{const account=snapshot.accounts[accountId];return account?{account,tab:snapshot.tabs[0]}:null},
      closeDocument:retireBrowserExtensionDocument,onFatal:()=>{throw Error('Unexpected fault fixture fatal')}
    })
    assert(coordinator,'coordinator unavailable')
    const c=coordinator,manager=c.lifecycle
    const grant=async()=>assert((await c.command({kind:'setAccount',id,accountId:a.id,enabled:true,acknowledgedPolicyDigest:d2.policyDigest})).status==='ok','A grant')
    assert((await c.command({kind:'checkUpdates'})).status==='ok','seed feed')
    assert((await c.command({kind:'install',id})).status==='ok','seed package')
    assert((await c.command({kind:'setGlobal',id,enabled:true})).status==='ok','global enable')
    for(const accountId of [a.id,b.id])assert((await c.command({kind:'setAccount',id,accountId,enabled:true,acknowledgedPolicyDigest:d1.policyDigest})).status==='ok','seed individual grant')
    win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}})
    setChromeWindow(win)
    setBrowserExtensionLifecycle(manager,{
      needsBoundary:(accountId,url)=>c.needsBoundary(accountId,url),
      prepareBoundary:(binding,url)=>c.prepareBoundary(binding,url),
      canRecover:ticket=>c.canRecover(ticket),
      prepareView:async(binding,url,ticket)=>{
        if(binding.accountId===a.id){
          const selected=mode,held=gate,load=binding.runtime.load,remove=binding.runtime.remove
          binding.runtime.load=async(path,d,signal)=>{
            seen.push({mode:selected,version:d.version})
            if(selected==='late'){
              observed.late=binding;observed.lateSignal=signal
              assert(held,'missing late gate')
              await held.promise
              // Model a non-cancellable native operation completing only after
              // the adapter deadline. Actual native registration, then late result.
              assert(signal.aborted&&!binding.isAlive()&&!liveViews().has(a.id),'late registration on a live document')
              const actual=await as.extensions.loadExtension(path,{allowFileAccess:false})
              observed.lateRegistered=as.extensions.getAllExtensions().some(x=>x.id===actual.id&&x.version===actual.version)
              return {id:actual.id,version:actual.version,path:actual.path}
            }
            const actual=await load(path,d,signal)
            if(selected==='reject')throw Error('Synthetic post-registration rejection without signed rollback')
            if(selected==='hold'){observed.hold=binding;assert(held,'missing hold gate');await held.promise}
            return actual
          }
          if(selected==='unload'){
            observed.unload=binding
            binding.runtime.remove=extensionId=>{if(removeFails)throw Error('Synthetic native unload failure');remove(extensionId)}
          }
        }
        const result=await c.prepareView(binding,url,ticket)
        if(binding.accountId===a.id)observed.lastResult=result.status
        return result
      }
    })
    const live=(account:Account)=>liveViews().get(account.id)?.view.webContents
    const waitView=async(account:Account,version:string|null,persisted:boolean,previous?:string):Promise<WebContents>=>{
      await until(async()=>{
        const wc=live(account)
        if(!wc||wc.isDestroyed()||wc.getURL()!==account.url||wc.isLoadingMainFrame())return false
        const value=await wc.executeJavaScript('({version:document.body?.dataset.extensionVersion??null,previous:document.body?.dataset.previous??null,persisted:window.__persisted===true,cookie:document.cookie.includes("be1='+account.name+'"),storage:localStorage.getItem("be1")==="'+account.name+'",tampered:window.__be1Tampered===true})').catch(()=>null) as {version:string|null;previous:string|null;persisted:boolean;cookie:boolean;storage:boolean;tampered:boolean}|null
        return !!value&&value.version===version&&value.persisted===persisted&&value.cookie&&value.storage&&!value.tampered&&(previous===undefined||value.previous===previous)
      },account.name+' '+(version??'plain')+' site data')
      const wc=live(account)!
      assert(wc.session.extensions.getAllExtensions().length===(version?1:0),'native registry count')
      return wc
    }
    const openA=async(next:Mode)=>{
      const old=live(a)
      a.status='closed';syncViews(snapshot)
      if(old)await until(()=>old.isDestroyed(),'explicit A close')
      mode=next;a.status='running';syncViews(snapshot)
    }
    syncViews(snapshot)
    await waitView(a,'1.0.0',false,'')
    const neighbor=await waitView(b,'1.0.0',false,'')
    const unchanged=()=>assert(live(b)===neighbor&&!neighbor.isDestroyed()&&bs.extensions.getAllExtensions()[0]?.version==='1.0.0'&&session.defaultSession.extensions.getAllExtensions().length===0,'neighbor or shell changed')
    assert(as!==bs&&d1.policyDigest===d2.policyDigest,'isolated partitions and identical policy')
    clock+=61;feed=signed([one.release,two.release],2,signing.privateKey,clock)
    assert((await c.command({kind:'checkUpdates'})).status==='ok','stage signed update without rollback')
    await openA('reject')
    await waitView(a,null,true)
    assert(observed.lastResult==='plain'&&seen.filter(x=>x.mode==='reject').map(x=>x.version).join(',')==='1.1.0','unexpected rollback or retry')
    unchanged()
    console.log('BE1 native faults: registered latest failed, no signed rollback, plain A preserved storage and B remains pinned')
    const packageFile=join(root,'packages',d2.digest,'files','fixture.js'),original=await readFile(packageFile)
    await writeFile(packageFile,'globalThis.__be1Tampered=true;')
    await openA('tamper')
    await waitView(a,null,true)
    assert(!seen.some(x=>x.mode==='tamper')&&observed.lastResult==='plain','tampered tree reached native load or rollback')
    assert((await readFile(packageFile,'utf8'))==='globalThis.__be1Tampered=true;','tampered evidence unexpectedly overwritten')
    unchanged()
    // Restore exact known synthetic bytes for subsequent independent faults.
    await writeFile(packageFile,original)
    await verifyBrowserPackage(join(root,'packages'),d2,true)
    console.log('BE1 native faults: altered staged script rejected before native registration; exact fixture restored only for subsequent cases')
    gate=barrier();const beforeLate=visitsA,started=performance.now()
    await openA('late')
    await until(()=>!!observed.late,'late native boundary entered')
    const timed=observed.late!
    await until(()=>!live(a)&&!timed.isAlive(),'actual readiness timeout retired blank document')
    assert(performance.now()-started>=7900&&observed.lateSignal?.aborted&&!manager.canReleaseAccount(a.id)&&visitsA===beforeLate,'timeout released partition or navigated')
    const attempts=seen.length
    await openA('none')
    await until(()=>!live(a),'reopen while late completion pending blocked')
    assert(seen.length===attempts&&visitsA===beforeLate&&!manager.canReleaseAccount(a.id),'new view reused quarantined pending slot')
    gate.release()
    await until(()=>observed.lateRegistered===true&&manager.canReleaseAccount(a.id)&&as.extensions.getAllExtensions().length===0,'actual late registration cleaned')
    assert(!live(a)&&visitsA===beforeLate,'late completion triggered navigation or auto-reopen')
    unchanged()
    await openA('none');await waitView(a,'1.1.0',true,'A')
    console.log('BE1 native faults: eight-second timeout, attempted reopen denied, actual late registration removed before explicit recovery')
    gate=barrier();const beforeHold=visitsA
    await openA('hold')
    await until(()=>!!observed.hold&&as.extensions.getAllExtensions().length===1,'native registration held')
    const holding=observed.hold!
    const revoke=c.revokeAccount(a.id)
    assert(!live(a),'destructive revoke did not synchronously retire pending view')
    await revoke
    await until(()=>!holding.isAlive(),'pending view destroyed')
    assert(!manager.canReleaseAccount(a.id)&&as.extensions.getAllExtensions().length===0&&visitsA===beforeHold,'pending revoke released slot or left registered extension')
    gate.release()
    await until(()=>manager.canReleaseAccount(a.id),'held completion release')
    assert(!live(a)&&visitsA===beforeHold,'held completion resurrected account')
    await openA('none');await waitView(a,null,true)
    unchanged()
    console.log('BE1 native faults: destructive revoke while native result held removes registration, never resurrects document')
    await grant();await openA('unload');await waitView(a,'1.1.0',true,'A')
    const beforeUnload=visitsA,unloading=observed.unload!
    await c.revokeAccount(a.id)
    await until(()=>!unloading.isAlive()&&!live(a),'unload failure closed document')
    assert(!manager.canReleaseAccount(a.id)&&as.extensions.getAllExtensions().length===1,'unload fault did not quarantine')
    await openA('none');await until(()=>!live(a),'occupied native partition reopen blocked')
    assert(visitsA===beforeUnload&&!manager.canReleaseAccount(a.id),'unsafe plain fallback after unload fault')
    unchanged()
    // Test-only explicit cleanup of the injected failure, not automatic
    // recovery in production. Neighbor stays live throughout.
    removeFails=false;manager.retire(unloading)
    await until(()=>manager.canReleaseAccount(a.id)&&as.extensions.getAllExtensions().length===0,'explicit native cleanup after fault injection')
    await openA('none');await waitView(a,null,true)
    unchanged()
    console.log('BE1 native faults: persistent native unload failure prevents reuse until verified native cleanup; neighbor unchanged')
    assert(requests===4&&!badRequest,'unexpected requests or credentials')
    await flushAll();c.pause();destroyAllViews();await until(()=>manager.idle(),'all native slots retired')
    setBrowserExtensionLifecycle(null)
    const result={ok:true,engine:process.versions.electron,noCompatibleRollback:true,tamperRejected:true,nativeTimeout:true,lateRegistrationRemoved:true,pendingRevoke:true,unloadQuarantine:true,accountIsolation:true,persistentSite:true,anonymousRequests:requests}
    await writeFile(join(app.getPath('userData'),'browser-extension-fault-result.json'),JSON.stringify(result),{flag:'wx'})
    console.log('BE1 native faults: '+JSON.stringify(result))
  }finally{
    gate?.release();removeFails=false
    try{coordinator?.pause()}finally{destroyAllViews();setChromeWindow(null);if(win&&!win.isDestroyed())win.destroy();server.closeAllConnections();server.close()}
  }
}
