import {app,BrowserWindow,session,type WebContents} from 'electron'
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto'
import {writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {join} from 'node:path'
import {emptySnapshot} from '@shared/workspace'
import {layoutPanels} from '@shared/layout'
import type {Account} from '@shared/types'
import {collectMetrics,resetMetrics} from '../metrics'
import {pkg,signed} from './nativeUpdateVerify'
import {BrowserExtensionCoordinator} from './coordinator'
import {applyStage,destroyAllViews,flushAll,liveViews,retireBrowserExtensionDocument,setBrowserExtensionLifecycle,setChromeWindow,syncViews} from '../views'

function assert(value:unknown,label:string):asserts value{if(!value)throw Error('BE1 performance: '+label)}
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))
async function until(fn:()=>boolean|Promise<boolean>,label:string){
  const deadline=performance.now()+15000
  while(performance.now()<deadline){if(await fn())return;await sleep(50)}
  throw Error('BE1 performance timed out: '+label)
}
const makeAccount=(tabId:string,origin:string,name:'A'|'B'):Account=>{
  const url=origin+'/game/'+name.toLowerCase()
  return {id:randomUUID(),tabId,name,url,homeUrl:url,color:'#334455',status:'running',muted:true,zoomFactor:1,lastActivityAt:null,poppedOut:false,freeBounds:null}
}
type Marks={version:string|null;previous:string|null;storage:string;cookie:boolean;ticks:number;extensionTicks:number;visible:boolean;persisted:boolean}
const marks=async(wc:WebContents,label:string):Promise<Marks>=>wc.executeJavaScript(
  '({version:document.body?.dataset.extensionVersion??null,previous:document.body?.dataset.previous??null,storage:localStorage.getItem("be1"),cookie:document.cookie.includes("be1='+label+'"),ticks:window.ticks,extensionTicks:Number(document.body?.dataset.extensionTicks??0),visible:document.visibilityState==="visible",persisted:window.__persisted===true})')
type Sample={index:number;deltaMs:number;cpu:number;workingSetMiB:number;gpuCpu:number|null;gpuWorkingSetMiB:number|null;processes:number;accountStates:string[];delayMs:number;rendererRoundTripMs:number;ticks:number[];extensionTicks:number[];requests:number[]}

/** Matched dev-only content-script workload; no service worker or real network. */
export async function verifyBrowserExtensionPerformance():Promise<void>{
  const scenario=process.env.IDLEPROJECT_BE1_PERFORMANCE_ACCOUNTS
  assert(!app.isPackaged&&process.argv.includes('--verify-browser-extensions-update-performance')&&process.env.IDLEPROJECT_VERIFY_RESULT==='1'&&['0','1','2'].includes(scenario??''),'fixture invocation')
  const count=Number(scenario),started=performance.now(),samples:Sample[]=[]
  let feed:Buffer=Buffer.alloc(0),bundle:Buffer=Buffer.alloc(0),packagePath='',updates=0,badRequest=false,siteRequests=0
  const activity={A:0,B:0}
  const server=createServer((req,res)=>{
    if(req.url==='/updates/index.json'||req.url===packagePath){
      updates++;if(req.method!=='GET'||req.headers.cookie||req.headers.authorization||req.headers.referer)badRequest=true
      const data=req.url==='/updates/index.json'?feed:bundle
      res.writeHead(200,{'content-type':'application/json','content-length':data.length});res.end(data);return
    }
    if(req.url==='/extension-tick/a'||req.url==='/extension-tick/b'){
      activity[req.url.endsWith('/a')?'A':'B']++;if(req.headers.cookie||req.headers.authorization)badRequest=true
      res.writeHead(204,{'cache-control':'no-store'});res.end();return
    }
    if(req.url!=='/game/a'&&req.url!=='/game/b'){res.writeHead(404);res.end();return}
    siteRequests++
    const label=req.url.endsWith('/a')?'A':'B'
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'})
    res.end('<!doctype html><title>Synthetic '+label+'</title><script>window.__persisted=localStorage.getItem("be1")==="'+label+'"&&document.cookie.includes("be1='+label+'");if(!localStorage.getItem("be1"))localStorage.setItem("be1","'+label+'");if(!document.cookie.includes("be1="))document.cookie="be1='+label+'; Max-Age=3600; Path=/; SameSite=Lax";window.ticks=0;setInterval(()=>{window.ticks++;document.getElementById("tick").textContent=String(window.ticks)},100)</script><body><h1>BE1 synthetic account '+label+'</h1><div id="tick"></div></body>')
  })
  let coordinator:BrowserExtensionCoordinator|null=null,win:BrowserWindow|undefined,completed=false
  const windowDiagnostics:Record<string,unknown>[]=[]
  const recordWindow=(phase:string,details:Record<string,unknown>={})=>{
    const alive=!!win&&!win.isDestroyed()
    const row={phase,elapsedMs:Math.round(performance.now()-started),alive,visible:alive?win!.isVisible():null,minimized:alive?win!.isMinimized():null,liveCount:liveViews().size,...details}
    if(windowDiagnostics.length===32)windowDiagnostics.shift()
    windowDiagnostics.push(row)
    console.log('BE1 performance diagnostic '+JSON.stringify(row))
  }
  try{
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
    const address=server.address();assert(address&&typeof address!=='string','loopback')
    const origin='http://127.0.0.1:'+address.port,tabId=randomUUID(),a=makeAccount(tabId,origin,'A'),b=makeAccount(tabId,origin,'B'),accounts=[a,b]
    const snapshot=emptySnapshot()
    snapshot.accounts={[a.id]:a,[b.id]:b};snapshot.tabs=[{id:tabId,name:'BE1 performance',baseUrl:origin,layout:'grid',accountOrder:[a.id,b.id],activeAccountId:a.id,archived:false}];snapshot.activeTabId=tabId
    const signing=generateKeyPairSync('ed25519'),key=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({type:'spki',format:'der'}).toString('base64')
    const prepared=pkg(origin,key,'1.0.0',null)
    const files=JSON.parse(prepared.data.toString()) as {schemaVersion:number;files:{path:string;data:string}[]}
    const file=files.files.find(x=>x.path==='fixture.js');assert(file,'fixture source')
    file.data=Buffer.from(Buffer.from(file.data,'base64').toString()+';let ticks=0;setInterval(()=>{document.body.dataset.extensionTicks=String(++ticks);if(ticks%5===0)void fetch("/extension-tick/"+location.pathname.slice(-1),{credentials:"omit",cache:"no-store"}).catch(()=>{})},1000);').toString('base64')
    bundle=Buffer.from(JSON.stringify(files))
    const d={...prepared.release.descriptor,digest:createHash('sha256').update(bundle).digest('hex'),bytes:bundle.length}
    packagePath='/updates/packages/'+d.digest+'.json'
    const clock=Math.floor(Date.now()/1000);feed=signed([{descriptor:d,rollbackDigest:null}],1,signing.privateKey,clock)
    coordinator=await BrowserExtensionCoordinator.open({root:join(app.getPath('userData'),'be1-perf'),updates:{source:{baseUrl:origin+'/updates/',key:signing.publicKey},engineMajor:d.engineMajor,allowLoopback:true,now:()=>clock}},{
      getAccount:accountId=>{const account=snapshot.accounts[accountId];return account?{account,tab:snapshot.tabs[0]}:null},
      closeDocument:retireBrowserExtensionDocument,onFatal:()=>{throw Error('BE1 performance native fatal')}
    })
    assert(coordinator,'coordinator unavailable')
    const c=coordinator,manager=c.lifecycle,id=d.id
    assert((await c.command({kind:'checkUpdates'})).status==='ok','signed feed')
    assert((await c.command({kind:'install',id})).status==='ok','stage package')
    assert((await c.command({kind:'setGlobal',id,enabled:true})).status==='ok','global enable')
    for(const account of accounts.slice(0,count))assert((await c.command({kind:'setAccount',id,accountId:account.id,enabled:true,acknowledgedPolicyDigest:d.policyDigest})).status==='ok','individual grant')
    win=new BrowserWindow({show:false,width:1000,height:650,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}})
    win.on('show',()=>recordWindow('show'))
    win.on('hide',()=>recordWindow('hide'))
    win.on('minimize',()=>recordWindow('minimize'))
    win.on('restore',()=>recordWindow('restore'))
    win.on('focus',()=>recordWindow('focus'))
    win.on('blur',()=>recordWindow('blur'))
    win.on('closed',()=>recordWindow('closed'))
    recordWindow('created')
    await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<title>IdleProject disposable performance verification</title><body>BE1 performance: keep visible</body>'))
    setChromeWindow(win)
    setBrowserExtensionLifecycle(manager,{needsBoundary:(accountId,url)=>c.needsBoundary(accountId,url),prepareBoundary:(binding,url)=>c.prepareBoundary(binding,url),canRecover:ticket=>c.canRecover(ticket),prepareView:(binding,url,ticket)=>c.prepareView(binding,url,ticket)})
    const stage={x:0,y:0,width:950,height:550}
    const report={stage,overlayOpen:false,chromeEditable:false,panels:layoutPanels(stage,snapshot.tabs[0],snapshot.accounts)}
    const live=(account:Account)=>liveViews().get(account.id)?.view.webContents
    const ready=async(account:Account,enabled:boolean,persisted:boolean):Promise<WebContents>=>{
      await until(async()=>{
        const wc=live(account)
        if(!wc||wc.isDestroyed()||wc.getURL()!==account.url||wc.isLoadingMainFrame())return false
        const m=await marks(wc,account.name).catch(()=>null)
        return !!m&&m.version===(enabled?'1.0.0':null)&&m.storage===account.name&&m.cookie&&m.persisted===persisted&&(!enabled||m.previous==='')
      },account.name+' document')
      const wc=live(account)!
      assert(wc.session.extensions.getAllExtensions().length===(enabled?1:0),'native registry count')
      return wc
    }
    win.show();recordWindow('after-show');const openAt=performance.now();syncViews(snapshot);applyStage(report)
    const readyMs=await Promise.all(accounts.map(async(account,i)=>{await ready(account,i<count,false);return performance.now()-openAt}))
    const startupMs=process.uptime()*1000,wa=live(a)!,wb=live(b)!,waSession=wa.session
    assert(wa.session!==wb.session&&session.defaultSession.extensions.getAllExtensions().length===0,'partition isolation')
    console.log('BE1 performance scenario '+count+' ready, warmup')
    const visible=()=>!!win&&!win.isDestroyed()&&win.isVisible()&&!win.isMinimized()
    let visibilityLost=false
    win.on('minimize',()=>{visibilityLost=true});win.on('hide',()=>{visibilityLost=true})
    const checkState=()=>({visibilityLost,sameA:live(a)===wa,sameB:live(b)===wb,aDestroyed:wa.isDestroyed(),bDestroyed:wb.isDestroyed()})
    recordWindow('ready',checkState())
    await sleep(5000)
    recordWindow('warmup-complete',checkState())
    const current=async()=>{
      const intact=visible()&&!visibilityLost&&live(a)===wa&&live(b)===wb&&liveViews().size===2
      if(!intact)recordWindow('guard-failed',checkState())
      assert(intact,'visibility or account churn')
      assert(await win!.webContents.executeJavaScript('document.visibilityState==="visible"')===true,'shell hidden')
      const m=await Promise.all([marks(wa,'A'),marks(wb,'B')])
      for(let i=0;i<2;i++)assert(m[i].visible&&m[i].cookie&&m[i].storage===accounts[i].name&&m[i].version===(i<count?'1.0.0':null)&&m[i].extensionTicks>=0,'document state')
      return m
    }
    const before=await current(),beforeRequests=[activity.A,activity.B]
    resetMetrics()
    const prime=collectMetrics(liveViews(),{accounts:snapshot.accounts,shell:win.webContents})
    let last=prime.monotonicMs,previous=before
    const sampleStart=performance.now()
    for(let i=0;i<120;i++){
      const expected=performance.now()+1000;await sleep(1000)
      const delayMs=Math.max(0,performance.now()-expected),rpcAt=performance.now(),m=await current(),rendererRoundTripMs=performance.now()-rpcAt
      const payload=collectMetrics(liveViews(),{accounts:snapshot.accounts,shell:win.webContents}),v=payload.measurement,cov=v.coverage,agg=payload.aggregate,deltaMs=payload.monotonicMs-last
      assert(v.state==='measured'&&!v.gap&&!v.truncated&&cov.complete&&cov.processComplete&&cov.cpuComplete&&cov.accountComplete&&cov.runningAccounts===2&&cov.attributedAccounts===2&&cov.rejectedRows===0&&cov.duplicateRows===0&&agg.cpu!==null&&agg.memoryBytes!==null,'incomplete sample '+(i+1))
      assert(deltaMs>=900&&deltaMs<=2500&&m.every((x,j)=>x.ticks>=previous[j].ticks&&x.extensionTicks>=previous[j].extensionTicks),'sample cadence or ticks')
      samples.push({index:i+1,deltaMs,cpu:agg.cpu,workingSetMiB:agg.memoryBytes/1048576,gpuCpu:agg.gpuCpu,gpuWorkingSetMiB:agg.gpuMemoryBytes===null?null:agg.gpuMemoryBytes/1048576,processes:cov.validProcesses,accountStates:accounts.map(x=>payload.perAccount[x.id].state),delayMs,rendererRoundTripMs,ticks:m.map(x=>x.ticks),extensionTicks:m.map(x=>x.extensionTicks),requests:[activity.A,activity.B]})
      last=payload.monotonicMs;previous=m
      if((i+1)%30===0)console.log('BE1 performance scenario '+count+': '+(i+1)+'/120')
    }
    const elapsedMs=performance.now()-sampleStart,tickDeltas=previous.map((m,i)=>m.ticks-before[i].ticks),extensionDeltas=previous.map((m,i)=>m.extensionTicks-before[i].extensionTicks),requestDeltas=[activity.A-beforeRequests[0],activity.B-beforeRequests[1]]
    assert(elapsedMs>=120000&&tickDeltas.every(t=>t>=Math.floor(elapsedMs/100*0.6)),'steady timer continuity')
    for(let i=0;i<2;i++)assert(i<count?extensionDeltas[i]>=Math.floor(elapsedMs/1000*0.6)&&requestDeltas[i]>0:extensionDeltas[i]===0&&requestDeltas[i]===0,'extension workload isolation')
    assert(!badRequest&&updates===2&&siteRequests===2,'unexpected fetch or navigation')
    let disable:null|{unloadMs:number;reopenMs:number;neighborUnchanged:boolean;quietMs:number}=null
    if(count>0){
      const disabledAt=performance.now()
      assert((await c.command({kind:'setAccount',id,accountId:a.id,enabled:false})).status==='ok','disable A')
      a.status='closed';syncViews(snapshot)
      await until(()=>wa.isDestroyed()&&manager.canReleaseAccount(a.id)&&waSession.extensions.getAllExtensions().length===0,'A native unload')
      const unloadMs=performance.now()-disabledAt,reopenAt=performance.now()
      a.status='running';syncViews(snapshot);applyStage(report)
      const plain=await ready(a,false,true),reopenMs=performance.now()-reopenAt
      await sleep(1000)
      const quiet=activity.A,neighborBefore=activity.B
      await sleep(6000)
      const ma=await marks(plain,'A'),mb=await marks(wb,'B')
      assert(visible()&&!visibilityLost&&live(b)===wb&&mb.version===(count===2?'1.0.0':null)&&mb.storage==='B'&&mb.cookie&&ma.version===null&&ma.extensionTicks===0&&ma.cookie&&ma.storage==='A'&&activity.A===quiet&&(count===2?activity.B>neighborBefore:activity.B===neighborBefore),'targeted unload and quiet interval')
      disable={unloadMs,reopenMs,neighborUnchanged:true,quietMs:6000}
    }
    assert(!badRequest&&session.defaultSession.extensions.getAllExtensions().length===0,'final isolation')
    await flushAll();c.pause();destroyAllViews();await until(()=>manager.idle(),'native slots retired')
    setBrowserExtensionLifecycle(null)
    const result={ok:true,engine:process.versions.electron,count,startupMs,fixtureReadyMs:openAt-started,readyMs,elapsedMs,tickDeltas,extensionDeltas,requestDeltas,disable,updates,siteRequests,samples,windowDiagnostics}
    await writeFile(join(app.getPath('userData'),'browser-extension-performance.json'),JSON.stringify(result),{flag:'wx'})
    completed=true
    console.log('BE1 performance scenario '+count+' complete')
  }finally{
    try{if(!completed)await writeFile(join(app.getPath('userData'),'browser-extension-performance-partial.json'),JSON.stringify({count,samples,updates,siteRequests,activity,windowDiagnostics}),{flag:'wx'}).catch(()=>{})}
    finally{try{coordinator?.pause()}finally{destroyAllViews();setChromeWindow(null);if(win&&!win.isDestroyed())win.destroy();server.closeAllConnections();server.close()}}
  }
}
