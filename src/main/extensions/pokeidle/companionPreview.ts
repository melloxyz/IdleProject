import { dialog, type BrowserWindow, type WebContents } from 'electron'
import type { WorkspaceSnapshot } from '../../../shared/types'
import { companionEligible,companionText,validateCompanionCommand,type CompanionResult } from '../../../shared/extensions/companion'
import { POKEIDLE_EXTENSION,POKEIDLE_ORIGIN } from './hud'
import { createPokeIdleCompanionBroker } from './provider'
import { AccountGenerations } from '../accountGenerations'
import { ExtensionRegistry } from '../registry'
import { liveViews } from '../../views'

const result=(status:CompanionResult['status'],authorized=false,hud:CompanionResult['hud']=null):CompanionResult=>({status,authorized,hud})
// PC2 fixture-only authorization. A normal startup never registers a fixture.
export class CompanionPreview {
  private readonly fixtures=new Map<string,WebContents>()
  private readonly pending=new Set<string>()
  private epoch=0
  private readonly generations=new AccountGenerations(id=>this.broker.revokeAccount(id))
  private readonly broker=createPokeIdleCompanionBroker((id,account)=>this.registry.authority(id,account),id=>this.generations.resolve(id),id=>{
    const contents=this.fixtures.get(id),g=this.generations.resolve(id)
    return contents&&g&&liveViews().get(id)?.view.webContents===contents?{contents,generation:g.generation}:null
  })
  constructor(private readonly registry:ExtensionRegistry,private readonly snapshot:()=>WorkspaceSnapshot){}
  registerFixture(id:string,contents:WebContents){
    if(this.fixtures.has(id)||liveViews().get(id)?.view.webContents!==contents)throw new Error('invalid fixture')
    this.fixtures.set(id,contents)
    const invalidate=()=>{this.epoch++;this.generations.invalidate(id)}
    const activate=()=>{invalidate();if(!contents.isDestroyed()&&contents.getURL()===POKEIDLE_ORIGIN+'/app')this.generations.activate(id,POKEIDLE_ORIGIN)}
    contents.on('did-start-navigation',details=>{if(details.isMainFrame)invalidate()})
    contents.on('did-navigate-in-page',(_event,_url,main)=>{if(main)activate()})
    contents.on('did-finish-load',activate)
    contents.on('did-fail-load',(_event,_code,_description,_url,main)=>{if(main)invalidate()})
    contents.on('render-process-gone',invalidate)
    contents.once('destroyed',()=>{invalidate();this.fixtures.delete(id)})
    activate()
  }
  invalidateAccount(id:string){this.epoch++;this.generations.invalidate(id)}
  invalidateAll(){this.epoch++;this.generations.invalidateAll()}
  private eligible(id:string){
    const a=this.snapshot().accounts[id],contents=this.fixtures.get(id)
    return a&&a.status==='running'&&!a.poppedOut&&companionEligible(a.homeUrl)&&contents&&!contents.isDestroyed()&&!contents.isCrashed()&&
      liveViews().get(id)?.view.webContents===contents&&contents.getURL()===POKEIDLE_ORIGIN+'/app'&&this.generations.resolve(id)
  }
  async command(input:unknown,win:BrowserWindow,allowed:()=>boolean):Promise<CompanionResult>{
    if(!validateCompanionCommand(input))throw new Error('Invalid companion command')
    const id=input.accountId
    if(input.kind==='interval'||input.kind==='capture'||input.kind==='automationSet')return result('unavailable')
    if(!allowed()||!this.eligible(id))return result('unavailable')
    const entry=this.registry.list().find(e=>e.manifest.id===POKEIDLE_EXTENSION&&e.compatible&&e.manifest.permissions.includes('game.state.read'))
    if(!entry)return result('unavailable')
    const authorized=()=>this.registry.authority(POKEIDLE_EXTENSION,id)?.permissions.includes('game.state.read')===true
    if(input.kind==='close')return result('locked')
    if(input.kind==='open'||input.kind==='status')return result(authorized()?'ready':'locked',authorized())
    if(this.pending.has(id))return result('unavailable',authorized())
    this.pending.add(id)
    const epoch=this.epoch
    const generation=this.generations.resolve(id)?.generation
    const current=()=>allowed()&&!win.isDestroyed()&&!win.webContents.isCrashed()&&this.epoch===epoch&&this.generations.resolve(id)?.generation===generation&&!!this.eligible(id)
    try{
      if(input.kind==='enable'){
        const locale=this.snapshot().locale
        const response=await dialog.showMessageBox(win,{type:'warning',title:companionText(locale,'title'),message:companionText(locale,'consent'),detail:companionText(locale,'consentDetail')+'\n'+this.snapshot().accounts[id].name+'\n'+id+'\n'+POKEIDLE_ORIGIN+'\n'+entry.digest,buttons:[companionText(locale,'cancel'),companionText(locale,'confirm')],defaultId:0,cancelId:0,noLink:true})
        if(response.response!==1||!current())return result('locked')
        await this.registry.enable(POKEIDLE_EXTENSION,id,POKEIDLE_ORIGIN,['game.state.read'],entry.digest,current)
        if(!current()){await this.registry.revokeAccount(id);return result('unavailable')}
        return result('ready',true)
      }
      if(input.kind==='disable'){this.broker.revokeAccount(id);await this.registry.disable(POKEIDLE_EXTENSION,id);return result('locked')}
      if(!authorized())return result('locked')
      const lease=this.broker.open(POKEIDLE_EXTENSION,id,entry.digest)
      try{const hud=await this.broker.read(lease);return current()?result(hud.status,true,hud):result('unavailable')}
      finally{this.broker.close(lease)}
    }catch{return result('unavailable',authorized()&&!!this.eligible(id))}
    finally{this.pending.delete(id)}
  }
}
