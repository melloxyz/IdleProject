import { dialog,type BrowserWindow,type WebContents } from 'electron'
import { createHash } from 'node:crypto'
import type { WorkspaceSnapshot } from '../../../shared/types'
import { companionEligible,companionText,validateCompanionCommand,type CompanionResult } from '../../../shared/extensions/companion'
import { createPokeIdleCompanionBroker } from './provider'
import { POKEIDLE_ORIGIN,POKEIDLE_EXTENSION } from './hud'
import { AccountGenerations } from '../accountGenerations'
import { PanelConsent,eligibleLiveAccount } from './liveConsent'
import { liveViews } from '../../views'
import { liveText } from '../../../shared/extensions/liveText'
import { CompanionConsentStore } from './consentStore'

// Built-in provider only: persisted explicit intent, never imported or granted
// by an extension package. The scope identifier is versioned with this contract.
export const DIGEST=createHash('sha256').update('idleproject.pokeidle:visible-hud-hunt-read:v1').digest('hex')
const result=(status:CompanionResult['status'],authorized=false,hud:CompanionResult['hud']=null):CompanionResult=>({status,authorized,hud,live:true})
export class LiveCompanion{
  private readonly consent=new PanelConsent()
  private readonly generations=new AccountGenerations(id=>this.broker.revokeAccount(id))
  private readonly broker=createPokeIdleCompanionBroker((extension,id)=>{
    const b=this.binding(id)
    if(extension!==POKEIDLE_EXTENSION||!b)return null
    const revision=this.consent.authority(id,b.contents,b.generation)
    return revision===null||!this.saved?.has(id)?null:{digest:DIGEST,origin:POKEIDLE_ORIGIN,revision,permissions:['game.state.read']}
  },id=>this.generations.resolve(id),id=>this.binding(id))
  private window:BrowserWindow|null=null
  private allowed:()=>boolean=()=>false
  private pending=false
  private readonly attempts=new WeakMap<WebContents,number>()
  constructor(private readonly snapshot:()=>WorkspaceSnapshot,private readonly saved:CompanionConsentStore|null){}
  async revokeSaved(id:string){this.invalidateAccount(id);await this.saved?.revoke(id)}
  async revokeAllSaved(){this.invalidateAll();await this.saved?.revokeAll()}
  private visible():boolean{return !!this.window&&!this.window.isDestroyed()&&this.window.isVisible()&&!this.window.isMinimized()&&!this.window.webContents.isCrashed()&&this.allowed()}
  private binding(id:string){
    const s=this.snapshot(),a=s.accounts[id],contents=liveViews().get(id)?.view.webContents,g=this.generations.resolve(id)
    if(!this.visible()||!contents||!g||contents.isDestroyed()||contents.isCrashed()||contents.isLoadingMainFrame()||!eligibleLiveAccount(a,s.activeTabId,contents.getURL()))return null
    return {contents,generation:g.generation}
  }
  invalidateAccount(id:string){this.consent.invalidate(id);this.generations.invalidate(id)}
  invalidateAll(){this.consent.reset();this.generations.invalidateAll();this.window=null;this.allowed=()=>false}
  sessionChanged(id:string,url?:string){
    this.invalidateAccount(id)
    if(url&&this.consent.current(id)!==null&&eligibleLiveAccount(this.snapshot().accounts[id],this.snapshot().activeTabId,url))this.generations.activate(id,POKEIDLE_ORIGIN)
  }
  async command(input:unknown,win:BrowserWindow,allowed:()=>boolean):Promise<CompanionResult>{
    if(!validateCompanionCommand(input))throw new Error('Invalid companion command')
    const id=input.accountId
    if(input.kind==='close'){this.consent.close(id);this.generations.invalidate(id);return result('locked')}
    if(!this.saved||!allowed()||win.isDestroyed()||!win.isVisible()||win.isMinimized())return result('unavailable',!!this.saved?.has(id)&&this.consent.current(id)!==null)
    if(input.kind==='open'){
      this.invalidateAll()
      const s=this.snapshot(),a=s.accounts[id]
      if(!a||a.tabId!==s.activeTabId||a.status!=='running'||a.poppedOut||!companionEligible(a.homeUrl))return result('unavailable')
      this.window=win;this.allowed=allowed;this.consent.open(id)
      const contents=liveViews().get(id)?.view.webContents
      if(contents&&!contents.isDestroyed()&&eligibleLiveAccount(a,s.activeTabId,contents.getURL()))this.generations.activate(id,POKEIDLE_ORIGIN)
    }
    const revision=this.consent.current(id),b=this.binding(id)
    if(revision===null)return result('unavailable')
    if(input.kind==='disable'){this.consent.invalidate(id);this.broker.revokeAccount(id);try{await this.saved.revoke(id);return result('locked')}catch{return result('unavailable')}}
    if(!b)return result('unavailable',this.saved.has(id))
    if(this.saved.has(id)&&this.consent.authority(id,b.contents,b.generation)===null)this.consent.allow(id,revision,b.contents,b.generation)
    const authorized=()=>this.saved?.has(id)===true&&this.consent.authority(id,b.contents,b.generation)!==null
    if(input.kind==='open'||input.kind==='status')return result(authorized()?'ready':'locked',authorized())
    if(this.pending)return result('unavailable',authorized())
    this.pending=true
    const current=()=>this.consent.current(id)===revision&&this.binding(id)?.contents===b.contents&&this.binding(id)?.generation===b.generation
    try{
      if(input.kind==='enable'){
        if(authorized())return result('ready',true)
        const locale=this.snapshot().locale
        const response=await dialog.showMessageBox(win,{type:'warning',title:companionText(locale,'title'),message:companionText(locale,'consent'),detail:companionText(locale,'consentDetail')+'\n'+liveText(locale,'consent')+'\n'+this.snapshot().accounts[id].name+'\n'+POKEIDLE_ORIGIN,buttons:[companionText(locale,'cancel'),companionText(locale,'confirm')],defaultId:0,cancelId:0,noLink:true})
        if(response.response!==1||!current())return result('locked')
        await this.saved.allow(id)
        return current()&&this.consent.allow(id,revision,b.contents,b.generation)?result('ready',true):result('unavailable',this.saved.has(id))
      }
      if(!authorized())return result('locked')
      const now=performance.now(),previous=this.attempts.get(b.contents)
      if(previous!==undefined&&now-previous<1000)return result('unavailable',true)
      this.attempts.set(b.contents,now)
      const lease=this.broker.open(POKEIDLE_EXTENSION,id,DIGEST)
      try{const hud=await this.broker.read(lease);return current()&&authorized()?result(hud.status,true,hud):result('unavailable',this.consent.current(id)!==null&&this.saved.has(id))}
      finally{this.broker.close(lease)}
    }catch{return result('unavailable',this.consent.current(id)!==null&&this.saved.has(id))}
    finally{this.pending=false}
  }
}
