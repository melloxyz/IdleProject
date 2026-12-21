import {app,BrowserWindow,dialog,powerMonitor,session,type WebContents,type Session} from 'electron'
import {createHash,generateKeyPairSync} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {join} from 'node:path'
import type {BrowserCommand,BrowserCommandResult} from '@shared/browserExtensions/contract'
import type {ExtensionCommand,CenterResult} from '@shared/extensions/center'
import {partitionForAccount} from '@shared/partition'
import type {WorkspaceSnapshot} from '@shared/types'
import {exportMetadata,type WorkspaceAction} from '@shared/workspace'
import type {BrowserCoordinatorConfig} from './coordinator'
import {pkg,signed} from './nativeUpdateVerify'
import {liveViews} from '../views'

function assert(value:unknown,label:string):asserts value{if(!value)throw Error('BE1 primary: '+label)}
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
async function until(fn:()=>boolean|Promise<boolean>,label:string){
  const end=Date.now()+15000
  while(Date.now()<end){if(await fn())return;await sleep(75)}
  throw Error('BE1 primary timed out: '+label)
}
const origin='https://be1-primary.invalid'
const profile=()=>app.getPath('userData')
const live=(id:string)=>liveViews().get(id)?.view.webContents
const siteLabel=(url:string)=>url.endsWith('/a')?'A':(url.endsWith('/b')||url.endsWith('/b-new'))?'B':url.endsWith('/c')?'C':'D'
/** Only after the primary fixture guard has established an empty disposable profile.
 * The real shell/preload/IPC, view callbacks, registry, shutdown and updater
 * preparation are used. HTTPS game documents are intercepted on fixture partitions. */
export async function verifyBrowserExtensionPrimary(boot:(config:BrowserCoordinatorConfig)=>Promise<BrowserWindow>,
  prepareUpdate:()=>Promise<void>,resumeUpdate:()=>void):Promise<void>{
  assert(!app.isPackaged&&process.argv.includes('--verify-browser-extensions-primary')&&process.env.IDLEPROJECT_VERIFY_RESULT==='1','fixture invocation')
  const signing=generateKeyPairSync('ed25519')
  const manifestKey=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({type:'spki',format:'der'}).toString('base64')
  const one=pkg(origin,manifestKey,'1.0.0',null),d=one.release.descriptor,id=d.id
  let clock=Math.floor(Date.now()/1000),feed=signed([one.release],1,signing.privateKey,clock),failFeed=false,requests=0,badRequest=false
  const server=createServer((req,res)=>{
    if(req.method!=='GET'||req.headers.cookie||req.headers.authorization||req.headers.referer)badRequest=true
    requests++
    if(req.url==='/updates/index.json'&&failFeed){res.writeHead(503);res.end();return}
    const data=req.url==='/updates/index.json'?feed:req.url==='/updates/packages/'+d.digest+'.json'?one.data:null
    if(!data){res.writeHead(404);res.end();return}
    res.writeHead(200,{'content-length':data.length,'content-type':'application/json'});res.end(data)
  })
  const savedOpen=dialog.showOpenDialog,savedMessage=dialog.showMessageBox
  let completed=false
  try{
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
    const address=server.address();assert(address&&typeof address!=='string','loopback server')
    let win=await boot({root:join(profile(),'be1-primary'),updates:{source:{baseUrl:'http://127.0.0.1:'+address.port+'/updates/',key:signing.publicKey},engineMajor:d.engineMajor,allowLoopback:true,now:()=>clock}})
    let shell=win.webContents
    const invoke=<T>(method:string,...args:unknown[])=>shell.executeJavaScript('window.idleproject['+JSON.stringify(method)+'](...'+JSON.stringify(args)+')') as Promise<T>
    await until(()=>shell.executeJavaScript('typeof window.idleproject==="object"').catch(()=>false),'trusted preload')
    const state=()=>invoke<WorkspaceSnapshot>('getState')
    const dispatch=(action:WorkspaceAction)=>invoke<WorkspaceSnapshot>('dispatch',action)
    const command=(c:BrowserCommand)=>invoke<BrowserCommandResult>('browserExtensionCommand',c)
    const mod=(c:ExtensionCommand)=>invoke<CenterResult>('extensionCommand',c)
    const bList=async()=>{const r=await command({kind:'list'});assert(r.status==='ok','browser list');assert(r.entries.length===1,'browser registry entry');return r.entries[0]}
    const mList=async()=>{const r=await mod({kind:'list'});assert(r.status==='ok'&&r.entries.length===1,'Mods registry entry');return r.entries[0]}
    const grant=async(accountId:string,enabled=true)=>assert((await command(enabled?{kind:'setAccount',id,accountId,enabled,acknowledgedPolicyDigest:d.policyDigest}:{kind:'setAccount',id,accountId,enabled})).status==='ok','browser grant')
    const tab=async(name:string)=>{const s=await dispatch({type:'tab/create',name,baseUrl:origin});return s.tabs.find(t=>t.name===name)!.id}
    const make=async(tabId:string,label:string)=>{
      const s=await dispatch({type:'account/create',tabId,name:label,url:origin+'/game/'+label.toLowerCase()})
      const accountId=s.tabs.find(t=>t.id===tabId)!.accountOrder.at(-1)!
      const ses=session.fromPartition(partitionForAccount(accountId))
      ses.protocol.handle('https',req=>{
        if(!req.url.startsWith(origin+'/game/'))return new Response('blocked',{status:403})
        const label=siteLabel(req.url)
        return new Response('<!doctype html><title>BE1 fixture</title><script>window.__persisted=localStorage.getItem("be1")==="'+label+'"&&document.cookie.includes("be1='+label+'");if(!localStorage.getItem("be1"))localStorage.setItem("be1","'+label+'");if(!document.cookie.includes("be1="))document.cookie="be1='+label+'; Max-Age=3600; Path=/; Secure; SameSite=Lax";</script><body>Fixture</body>',{headers:{'content-type':'text/html','cache-control':'no-store'}})
      })
      return {id:accountId,ses}
    }
    const waitView=async(accountId:string,active:boolean,persisted?:boolean)=>{
      await until(async()=>{
        const wc=live(accountId)
        if(!wc||wc.isDestroyed()||wc.isLoadingMainFrame()||!wc.getURL().startsWith(origin+'/game/'))return false
        return await wc.executeJavaScript('(document.body?.dataset.extensionVersion==="1.0.0")==='+active+(persisted===undefined?'':'&&window.__persisted==='+persisted)).catch(()=>false)===true
      },'account view '+(active?'active':'plain'))
      const wc=live(accountId)!
      assert(wc.session.extensions.getAllExtensions().length===(active?1:0),'native registry mismatch')
      return wc
    }
    const cookie=async(ses:Session,label:string)=>assert((await ses.cookies.get({url:origin,name:'be1'}))[0]?.value===label,'isolated persistent cookie')
    const empty=async(ses:Session)=>assert((await ses.cookies.get({url:origin,name:'be1'})).length===0,'session cookie not wiped')
    const retired=async(accountId:string,wc:WebContents,ses:Session)=>{
      await until(()=>wc.isDestroyed()&&!live(accountId)&&ses.extensions.getAllExtensions().length===0,'document retired')
    }
    const reopen=async(accountId:string,active:boolean,persisted?:boolean)=>{
      const old=live(accountId)
      await dispatch({type:'account/setStatus',id:accountId,status:'closed'})
      if(old)await until(()=>old.isDestroyed(),'explicit close')
      await dispatch({type:'account/setStatus',id:accountId,status:'running'})
      return waitView(accountId,active,persisted)
    }
    const t=await tab('BE1 primary'),a=await make(t,'A'),b=await make(t,'B')
    assert((await command({kind:'checkUpdates'})).status==='ok','signed feed')
    assert((await command({kind:'install',id})).status==='ok','browser install')
    assert((await command({kind:'setGlobal',id,enabled:true})).status==='ok','browser global enable')
    await grant(a.id);await grant(b.id)
    const panel=Buffer.from(JSON.stringify({title:'Synthetic Mod',text:'Independent static panel'}))
    const manifest={schemaVersion:1,id:'fixture.reader',version:'1.0.0',engine:'>=0.4.0 <1.0.0',name:{en:'Fixture reader'},description:{en:'Synthetic fixture'},scope:{kind:'game',origins:[origin]},permissions:['panel.render'],files:[{path:'panel.json',size:panel.length,sha256:createHash('sha256').update(panel).digest('hex')}]}
    const modFile=join(profile(),'be1-mod.idleext')
    await writeFile(modFile,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(manifest)).toString('base64')},{path:'panel.json',base64:panel.toString('base64')}]}))
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[modFile]})
    dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})
    assert((await mod({kind:'pick'})).status==='ok','Mod install')
    const modId=manifest.id,modDigest=(await mList()).digest
    const modGrant=async(accountId:string,enabled:boolean)=>assert((await mod({kind:enabled?'enable':'disable',id:modId,digest:modDigest,accountId})).status==='ok','Mod grant')
    await modGrant(a.id,true);await modGrant(b.id,true)
    let wa=await reopen(a.id,true,false),wb=await reopen(b.id,true,false)
    await until(async()=>{const m=await mList();return m.accounts.filter(x=>x.enabled&&x.live).length===2&&m.panel?.text==='Independent static panel'},'simultaneous native extension and Mod')
    await modGrant(b.id,false)
    assert(live(b.id)===wb&&wb.session.extensions.getAllExtensions().length===1&&(await bList()).grants.length===2,'Mod disable affected browser extension')
    await modGrant(b.id,true)
    await grant(a.id,false)
    wa=await waitView(a.id,false,true)
    await until(async()=>{const m=await mList();return m.accounts.filter(x=>x.enabled&&x.live).length===2},'Mod grant survives browser disable')
    assert(live(b.id)===wb,'browser disable affected B')
    await grant(a.id);wa=await reopen(a.id,true,true)
    console.log('BE1 primary: simultaneous Mod and browser extension, independent preference commands and native session')
    // Keep the real native clear in flight while testing competing destructive
    // commands. The disposable session delegates to its actual implementation.
    const originalClear=a.ses.clearStorageData
    let entered=false,release!:()=>void
    const held=new Promise<void>(resolve=>{release=resolve})
    a.ses.clearStorageData=async(...args)=>{entered=true;await held;return originalClear.apply(a.ses,args)}
    const clearing=invoke('clearSession',a.id)
    let competingDeletion:Promise<boolean>|undefined
    try{
      await until(()=>entered,'held native session clear')
      const busyFile=join(profile(),'be1-busy-import.json')
      await writeFile(busyFile,JSON.stringify(exportMetadata(await state())))
      dialog.showOpenDialog=async()=>({canceled:false,filePaths:[busyFile]})
      competingDeletion=dispatch({type:'account/delete',id:a.id}).then(()=>false,()=>true)
      assert(await Promise.race([competingDeletion,sleep(2000).then(()=>false)]),'pending session clear allowed destructive account deletion')
      assert(await invoke<boolean>('importWorkspace')===false,'pending session clear allowed import')
      assert(await prepareUpdate().then(()=>false,()=>true),'pending session clear allowed updater shutdown')
      assert(live(b.id)===wb,'busy destructive command changed neighboring B')
    }finally{release();try{await clearing;await competingDeletion}finally{a.ses.clearStorageData=originalClear}}
    console.log('BE1 primary: competing deletion, import and updater preparation rejected during held real clear')
    await retired(a.id,wa,a.ses);await empty(a.ses);await cookie(b.ses,'B')
    assert(!(await bList()).grants.some(g=>g.accountId===a.id)&&(await mList()).accounts.find(x=>x.id===a.id)?.enabled===false&&live(b.id)===wb,'session-clear consent or neighbor')
    wa=await reopen(a.id,false,false);await grant(a.id);wa=await reopen(a.id,true,true)
    // Reverse race: removal has committed and its actual native wipe is held.
    // An unrelated account clear must be rejected without disturbing B.
    let removalEntered=false,releaseRemoval!:()=>void
    const heldRemoval=new Promise<void>(resolve=>{releaseRemoval=resolve})
    a.ses.clearStorageData=async(...args)=>{removalEntered=true;await heldRemoval;return originalClear.apply(a.ses,args)}
    const removing=dispatch({type:'account/delete',id:a.id})
    try{
      await until(()=>removalEntered,'held removal wipe')
      assert(await invoke('clearSession',b.id).then(()=>false,()=>true),'pending removal allowed concurrent clear')
      assert(live(b.id)===wb,'pending removal disturbed B')
    }finally{releaseRemoval();try{await removing}finally{a.ses.clearStorageData=originalClear}}
    await retired(a.id,wa,a.ses);await empty(a.ses)
    assert(!(await bList()).grants.some(g=>g.accountId===a.id)&&!(await state()).accounts[a.id]&&live(b.id)===wb,'account delete cleanup/neighbor')
    console.log('BE1 primary: clear session and delete account revoke actual native document before isolated wipe')
    const ct=await tab('Retain data'),c=await make(ct,'C')
    await grant(c.id);const wc=await reopen(c.id,true,false)
    assert(await dispatch({type:'tab/delete',id:ct,wipeAccounts:false}).then(()=>false,()=>true),'non-wiping tab deletion IPC accepted')
    assert((await bList()).grants.some(g=>g.accountId===c.id)&&live(c.id)===wc&&live(b.id)===wb,'invalid tab deletion changed authority')
    await cookie(c.ses,'C')
    const dt=await tab('Wipe data'),extra=await make(dt,'D')
    await grant(extra.id);const wd=await reopen(extra.id,true,false)
    await dispatch({type:'tab/delete',id:dt,wipeAccounts:true})
    await retired(extra.id,wd,extra.ses);await empty(extra.ses)
    assert(!(await bList()).grants.some(g=>g.accountId===extra.id)&&!(await state()).accounts[extra.id]&&live(b.id)===wb,'tab wipe cleanup/neighbor')
    console.log('BE1 primary: non-wiping tab deletion IPC rejected; allowed tab deletion revokes browser grants and wipes only the target')
    const metadata=exportMetadata(await state())
    metadata.accounts[b.id].homeUrl=origin+'/game/b-new'
    metadata.accounts[b.id].url=origin+'/game/b-new'
    const importFile=join(profile(),'be1-import.json')
    await writeFile(importFile,JSON.stringify(metadata))
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[importFile]})
    assert(await invoke<boolean>('importWorkspace'),'confirmed actual workspace import')
    await retired(b.id,wb,b.ses);await cookie(b.ses,'B');await retired(c.id,wc,c.ses);await cookie(c.ses,'C')
    assert((await bList()).grants.length===0&&(await mList()).accounts.every(x=>!x.enabled)&&(await state()).accounts[b.id].homeUrl===origin+'/game/b-new'&&(await state()).accounts[b.id].status==='closed','import revocation/home identity')
    wb=await reopen(b.id,false,true);await grant(b.id);wb=await reopen(b.id,true,true)
    console.log('BE1 primary: import with same account ID and changed home revoked both consent stores, retained native partition')
    await prepareUpdate()
    await retired(b.id,wb,b.ses);await cookie(b.ses,'B')
    assert(await command({kind:'list'}).then(()=>false,()=>true),'workspace IPC available during updater shutdown')
    resumeUpdate()
    assert(!live(b.id)&&(await bList()).grants.length===1,'updater resume recreated or lost grant')
    wb=await reopen(b.id,true)
    console.log('BE1 primary: actual updater preparation/resume callbacks retire, flush and require explicit reopen')
    failFeed=true;clock+=86401
    const before=requests
    powerMonitor.emit('resume')
    await retired(b.id,wb,b.ses)
    await until(()=>requests>before,'resume check')
    assert(!(await bList()).reviewed&&!live(b.id),'expired trust remained active')
    wb=await reopen(b.id,false)
    failFeed=false;clock+=61;feed=signed([one.release],2,signing.privateKey,clock)
    assert((await command({kind:'checkUpdates'})).status==='ok'&&(await bList()).reviewed,'fresh authority after expiry')
    assert(live(b.id)===wb&&wb.session.extensions.getAllExtensions().length===0,'fresh authority silently reloaded')
    wb=await reopen(b.id,true)
    await cookie(b.ses,'B')
    assert(!badRequest,'feed request contained credentials')
    console.log('BE1 primary: simulated power resume with expired authority closed document; newly signed trust requires explicit reopen')
    let macWindowReopen:boolean|null=null
    if(process.platform==='darwin'){
      const plain=await reopen(c.id,false,true),oldB=wb,oldWindow=win,oldShell=shell
      const beforeClose=await state()
      assert(beforeClose.accounts[b.id].status==='running'&&beforeClose.accounts[c.id].status==='running','mac running account intent')
      let closed=false
      oldWindow.once('closed',()=>{closed=true})
      oldWindow.close()
      await until(()=>closed&&oldWindow.isDestroyed()&&oldShell.isDestroyed()&&BrowserWindow.getAllWindows().length===0,'mac last window closed')
      await retired(b.id,oldB,b.ses);await retired(c.id,plain,c.ses)
      await cookie(b.ses,'B');await cookie(c.ses,'C')
      // Real native window closure; the activation event is intentionally synthetic.
      app.emit('activate')
      await until(()=>BrowserWindow.getAllWindows().length===1,'mac activation recreated shell')
      win=BrowserWindow.getAllWindows()[0];shell=win.webContents
      assert(win!==oldWindow&&shell!==oldShell,'mac reused destroyed shell')
      await until(()=>shell.executeJavaScript('typeof window.idleproject==="object"').catch(()=>false),'mac trusted preload')
      const afterClose=await state(),grants=(await bList()).grants
      assert(afterClose.accounts[b.id]?.status==='running'&&afterClose.accounts[c.id]?.status==='running'&&
        grants.length===1&&grants[0].accountId===b.id,'mac account or grant continuity')
      wb=await waitView(b.id,true,true)
      const reopenedPlain=await waitView(c.id,false,true)
      assert(wb!==oldB&&reopenedPlain!==plain&&liveViews().size===2&&BrowserWindow.getAllWindows().length===1,'mac duplicate or stale native views')
      await cookie(b.ses,'B');await cookie(c.ses,'C')
      await dispatch({type:'account/setStatus',id:c.id,status:'closed'})
      await retired(c.id,reopenedPlain,c.ses)
      macWindowReopen=true
      console.log('BE1 primary: real macOS last-window close, simulated activate, independent restored accounts and native registrations')
    }
    const final=wb
    // Keep a different account's real native clear pending as the primary
    // starts quitting. Release only after before-quit and check completion.
    const finalClear=c.ses.clearStorageData
    let quitClearEntered=false,quitClearDone=false,releaseQuitClear!:()=>void
    const heldQuitClear=new Promise<void>(resolve=>{releaseQuitClear=resolve})
    c.ses.clearStorageData=async(...args)=>{
      quitClearEntered=true
      try{await heldQuitClear;await finalClear.apply(c.ses,args);quitClearDone=true}
      finally{c.ses.clearStorageData=finalClear}
    }
    void invoke('clearSession',c.id).catch(()=>undefined)
    try{await until(()=>quitClearEntered,'held clear before real quit')}
    catch(error){releaseQuitClear();throw error}
    let linuxWindowClosed=false
    let linuxLastWindowClose:boolean|null=process.platform==='linux'?false:null
    if(process.platform==='linux')win.once('closed',()=>{linuxWindowClosed=true})
    app.once('before-quit',()=>{
      if(process.platform==='linux')linuxLastWindowClose=linuxWindowClosed&&win.isDestroyed()&&BrowserWindow.getAllWindows().length===0
      setTimeout(releaseQuitClear,1000)
    })
    // Real before-quit handler must retire the final live document and flush
    // before will-quit. The launcher also requires isolation-result.json.
    app.once('will-quit',()=>{
      server.closeAllConnections();server.close()
      const result={ok:quitClearDone&&final.isDestroyed()&&b.ses.extensions.getAllExtensions().length===0&&!live(b.id),engine:process.versions.electron,
        simultaneousMods:true,clearSession:true,accountDelete:true,reverseClearGuard:true,tabDelete:true,importHome:true,updaterResume:true,expiryResume:true,quit:true,quitWaitsForClear:quitClearDone,
        platform:process.platform,macWindowReopen,linuxLastWindowClose}
      writeFileSync(join(profile(),'browser-extension-primary-result.json'),JSON.stringify(result))
      console.log('BE1 primary: '+JSON.stringify(result))
    })
    completed=true
    if(process.platform==='linux'){
      // The real last-window-close handler must initiate quit itself. Do not
      // return to startPrimary's beginQuit() and accidentally mask a failure.
      win.close()
      await new Promise<void>((_,reject)=>setTimeout(()=>reject(Error('BE1 primary: Linux last-window close did not complete quit')),15000))
    }
  }finally{
    dialog.showOpenDialog=savedOpen;dialog.showMessageBox=savedMessage
    if(!completed){server.closeAllConnections();server.close()}
  }
}
