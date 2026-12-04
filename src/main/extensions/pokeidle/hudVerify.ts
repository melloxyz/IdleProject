import { BrowserWindow,session } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdtemp,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { ExtensionRegistry } from '../registry'
import { AccountGenerations } from '../accountGenerations'
import { createPokeIdleHudBroker } from './provider'
import { POKEIDLE_EXTENSION,POKEIDLE_ORIGIN } from './hud'
import { configureSessionPolicy } from '../../securityPolicy'
import { withProbeDeadline } from '../../../shared/extensions/isolationPolicy'

export async function verifyPokeIdleHud(version:string):Promise<void>{
  const root=await mkdtemp(join(tmpdir(),'idleproject-pc1-'))
  const path=join(root,'synthetic.idleext')
  const a=randomUUID(),b=randomUUID(),url=POKEIDLE_ORIGIN+'/app'
  const windows=new Map<string,BrowserWindow>()
  const sessions:Electron.Session[]=[]
  const manifest={schemaVersion:1,id:POKEIDLE_EXTENSION,version:'1.0.0',engine:'>=0.4.0 <1.0.0',
    name:{en:'Synthetic HUD test'},description:{en:'Verification only'},scope:{kind:'game',origins:[POKEIDLE_ORIGIN]},permissions:['game.state.read'],files:[]}
  try{
    await writeFile(path,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(manifest)).toString('base64')}]}))
    const registry=await ExtensionRegistry.open(root,version,id=>id===a||id===b?POKEIDLE_ORIGIN:undefined)
    const review=await registry.review(path)
    await registry.install(path,{digest:review.digest,previousDigest:null})
    const broker=createPokeIdleHudBroker((id,account)=>registry.authority(id,account),id=>generations.resolve(id),id=>{
      const w=windows.get(id),g=generations.resolve(id)
      return w&&!w.isDestroyed()&&g?{contents:w.webContents,generation:g.generation}:null
    })
    const generations=new AccountGenerations(id=>broker.revokeAccount(id))
    const create=async(id:string,html:string)=>{
      const ses=session.fromPartition('pc1-fixture-'+randomUUID(),{cache:false})
      sessions.push(ses)
      assert.equal(ses.isPersistent(),false)
      configureSessionPolicy(ses,false)
      // No external request can pass this session's allowlist. Even the exact game
      // origin is intercepted by an in-memory response; never forward to network.
      ses.webRequest.onBeforeRequest((details,cb)=>cb({cancel:details.url!==url||details.resourceType!=='mainFrame'}))
      ses.protocol.handle('https',req=>req.url===url?new Response('<!doctype html>'+html,{headers:{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",'cache-control':'no-store'}}):new Response(null,{status:403}))
      const w=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,devTools:false,backgroundThrottling:false}})
      windows.set(id,w)
      w.webContents.setWindowOpenHandler(()=>({action:'deny'}))
      w.webContents.on('did-start-navigation',details=>{if(details.isMainFrame)generations.invalidate(id)})
      w.webContents.on('did-finish-load',()=>generations.activate(id,POKEIDLE_ORIGIN))
      w.webContents.on('render-process-gone',()=>generations.invalidate(id))
      w.webContents.on('destroyed',()=>generations.invalidate(id))
      await withProbeDeadline(w.loadURL(url),8000,()=>w.destroy())
    }
    await create(a,'<div id="tr-level">42</div><div id="tr-gold">1.234</div><div id="tr-xp-txt">100 / 250</div><div id="secret">synthetic secret</div>')
    await create(b,'<div id="tr-level">7</div><div id="tr-gold" style="display:none">99</div><div id="tr-xp-txt">malformed</div>')
    assert.throws(()=>broker.open(POKEIDLE_EXTENSION,a,review.digest))
    await registry.enable(POKEIDLE_EXTENSION,a,POKEIDLE_ORIGIN,['game.state.read'],review.digest)
    const leaseA=broker.open(POKEIDLE_EXTENSION,a,review.digest)
    assert.deepEqual(await broker.read(leaseA),{status:'ready',level:42,gold:1234,xp:{current:100,required:250}})
    await assert.rejects(broker.read(leaseA))
    assert.throws(()=>broker.open(POKEIDLE_EXTENSION,b,review.digest))
    await registry.enable(POKEIDLE_EXTENSION,b,POKEIDLE_ORIGIN,['game.state.read'],review.digest)
    await assert.rejects(broker.read(leaseA))
    const leaseB=broker.open(POKEIDLE_EXTENSION,b,review.digest)
    assert.deepEqual(await broker.read(leaseB),{status:'partial',level:7,gold:null,xp:null})
    generations.invalidate(b)
    await assert.rejects(broker.read(leaseB))
    await registry.disable(POKEIDLE_EXTENSION,a)
    assert.throws(()=>broker.open(POKEIDLE_EXTENSION,a,review.digest))
    broker.revokeAll()
    console.log('Verified PC1 synthetic Electron HUD: fixed isolated-world reads, distinct accounts, exact registry consent, hidden/malformed values, cadence, revocation')
  }finally{
    for(const w of windows.values())if(!w.isDestroyed())w.destroy()
    for(const ses of sessions){await ses.clearStorageData();await ses.clearCache();await ses.closeAllConnections();ses.protocol.unhandle('https')}
    await rm(root,{recursive:true,force:true})
  }
}
