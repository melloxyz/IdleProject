import { dialog,type BrowserWindow,type WebContents } from 'electron'
import type { WorkspaceSnapshot } from '../../../shared/types'
import { companionEligible,companionText,validateCompanionCommand,type CompanionResult } from '../../../shared/extensions/companion'
import { type RefreshMs } from '../../../shared/extensions/dynamicDashboard'
import { createPokeIdleCompanionBroker } from './provider'
import { POKEIDLE_ORIGIN,POKEIDLE_EXTENSION } from './hud'
import { AccountGenerations } from '../accountGenerations'
import { PanelConsent,eligibleLiveAccount } from './liveConsent'
import { liveViews } from '../../views'
import { liveText } from '../../../shared/extensions/liveText'
import { AutomaticInventoryCache,INVENTORY_SCAN_INTERVAL } from './automaticInventory'
import { enrichCatalog } from './catalogEnrichment'
import { AutomaticMarketCache,MARKET_SCAN_INTERVAL } from './automaticMarket'
import { inventoryText } from '../../../shared/extensions/inventoryText'
import {nativeChangeSource} from './nativeAutomation'
import type {AutomationOutcome} from '../../../shared/extensions/nativeAutomation'
import {nativeAutomationText} from '../../../shared/extensions/nativeAutomation'
import type { CompanionConsentStore } from './consentStore'
import type { ExtensionRegistry } from '../registry'

// Package controls presentation; trusted host owns the fixed adapter and leases.
export class LiveCompanion{
  private readonly consent=new PanelConsent()
  private readonly generations=new AccountGenerations(id=>this.broker.revokeAccount(id))
  private readonly broker=createPokeIdleCompanionBroker((extension,id)=>{
    const b=this.binding(id),a=this.authority(id)
    if(extension!==POKEIDLE_EXTENSION||!b||!a||this.consent.authority(id,b.contents,b.generation)===null)return null
    return a
  },id=>this.generations.resolve(id),id=>this.binding(id),()=>{
    const e=this.entry()
    const version=e&&e.digest===this.digest?this.registry?.dashboard(e.manifest.id,e.digest)?.version??1:1
    if(version===1||version===2||version===3)return version
    return this.scanRequested?4:version>=5&&this.marketRequested?(version>=6?6:5):1
  },()=>{const e=this.entry();const v=e&&e.digest===this.digest?this.registry?.dashboard(e.manifest.id,e.digest)?.version:0;return v===7?7:v===8||v===9?8:0})
  private window:BrowserWindow|null=null
  private allowed:()=>boolean=()=>false
  private digest:string|null=null
  private pending=false
  private readonly inventoryCache=new AutomaticInventoryCache()
  private readonly scanAttempts=new WeakMap<WebContents,number>()
  private scanRequested=false
  private readonly marketCache=new AutomaticMarketCache()
  private readonly marketAttempts=new WeakMap<WebContents,number>()
  private marketRequested=false
  private readonly denied=new Set<string>()
  private readonly attempts=new WeakMap<WebContents,number>()
  private readonly writeAttempts=new WeakMap<WebContents,number>()
  constructor(private readonly snapshot:()=>WorkspaceSnapshot,private readonly registry:ExtensionRegistry|null,private readonly fast:CompanionConsentStore|null){}
  private entry(){
    const e=this.registry?.list().find(e=>e.manifest.id===POKEIDLE_EXTENSION&&e.compatible)
    return e&&this.registry?.dashboard(e.manifest.id,e.digest)?e:null
  }
  private authority(id:string){
    if(this.denied.has(id))return null
    const a=this.registry?.authority(POKEIDLE_EXTENSION,id)
    return a&&a.digest===this.digest&&a.permissions.includes('game.state.read')&&a.permissions.includes('panel.render')?a:null
  }
  private interval(id:string):RefreshMs{return this.fast?.has(id)?1000:5000}
  private visible():boolean{return !!this.window&&!this.window.isDestroyed()&&this.window.isVisible()&&!this.window.isMinimized()&&!this.window.webContents.isCrashed()&&this.allowed()}
  private binding(id:string){
    const s=this.snapshot(),a=s.accounts[id],contents=liveViews().get(id)?.view.webContents,g=this.generations.resolve(id)
    if(!this.visible()||!contents||!g||contents.isDestroyed()||contents.isCrashed()||contents.isLoadingMainFrame()||!eligibleLiveAccount(a,s.activeTabId,contents.getURL()))return null
    return {contents,generation:g.generation}
  }
  async revokeSaved(id:string){this.invalidateAccount(id);await this.fast?.revoke(id).catch(()=>undefined)}
  async revokeAllSaved(){this.invalidateAll();await this.fast?.revokeAll().catch(()=>undefined)}
  invalidateAccount(id:string){if(this.consent.current(id)!==null){this.inventoryCache.clear();this.marketCache.clear()}this.consent.invalidate(id);this.generations.invalidate(id)}
  invalidateAll(){this.inventoryCache.clear();this.marketCache.clear();this.consent.reset();this.generations.invalidateAll();this.window=null;this.allowed=()=>false;this.digest=null}
  sessionChanged(id:string,url?:string){
    this.invalidateAccount(id)
    if(url&&this.consent.current(id)!==null&&eligibleLiveAccount(this.snapshot().accounts[id],this.snapshot().activeTabId,url))this.generations.activate(id,POKEIDLE_ORIGIN)
  }
  async command(input:unknown,win:BrowserWindow,allowed:()=>boolean):Promise<CompanionResult>{
    if(!validateCompanionCommand(input))throw new Error('Invalid companion command')
    const id=input.accountId
    const result=(status:CompanionResult['status'],authorized=false,hud:CompanionResult['hud']=null,automationOutcome?:AutomationOutcome):CompanionResult=>({status,authorized,hud,live:true,interval:this.interval(id),...(automationOutcome?{automationOutcome}:{})})
    if(input.kind==='close'){if(this.consent.current(id)!==null){this.inventoryCache.clear();this.marketCache.clear()}this.consent.close(id);this.generations.invalidate(id);return result('locked')}
    if(!allowed()||win.isDestroyed()||!win.isVisible()||win.isMinimized())return result('unavailable',!!this.authority(id)&&this.consent.current(id)!==null)
    if(input.kind==='capture'){
      const e=this.entry()
      // Explicit shell action before hiding the native view; no background grant.
      if(this.pending||this.consent.current(id)!==null||!liveViews().get(id)?.visible||!e||this.registry?.dashboard(e.manifest.id,e.digest)?.version!==3)return result('unavailable')
      const opened=await this.command({kind:'open',accountId:id},win,allowed)
      const revision=this.consent.current(id)
      try{return opened.authorized?await this.command({kind:'read',accountId:id},win,allowed):opened}
      finally{if(revision!==null&&this.consent.current(id)===revision){this.consent.close(id);this.generations.invalidate(id)}}
    }
    if(input.kind==='open'){
      this.invalidateAll()
      const e=this.entry(),s=this.snapshot(),a=s.accounts[id]
      if(!e||!a||a.tabId!==s.activeTabId||a.status!=='running'||a.poppedOut||!companionEligible(a.homeUrl))return result('unavailable')
      this.digest=e.digest;this.window=win;this.allowed=allowed;this.consent.open(id)
      const contents=liveViews().get(id)?.view.webContents
      if(contents&&!contents.isDestroyed()&&eligibleLiveAccount(a,s.activeTabId,contents.getURL()))this.generations.activate(id,POKEIDLE_ORIGIN)
    }
    const revision=this.consent.current(id),b=this.binding(id),registry=this.registry,entry=this.entry()
    if(revision===null||!registry||!entry||entry.digest!==this.digest)return result('unavailable')
    if(input.kind==='disable'){this.inventoryCache.clear();this.marketCache.clear();this.consent.invalidate(id);this.broker.revokeAccount(id);this.denied.add(id);try{await registry.disable(POKEIDLE_EXTENSION,id);this.denied.delete(id);return result('locked')}catch{return result('unavailable')}}
    if(input.kind==='interval'){
      if(!this.fast||!this.authority(id))return result('unavailable',!!this.authority(id))
      try{if(input.interval===1000)await this.fast.allow(id);else await this.fast.revoke(id);return result('ready',!!this.authority(id))}
      catch{return result('unavailable',!!this.authority(id))}
    }
    if(!b)return result('unavailable',!!this.authority(id))
    if(this.authority(id)&&this.consent.authority(id,b.contents,b.generation)===null)this.consent.allow(id,revision,b.contents,b.generation)
    const authorized=()=>!!this.authority(id)&&this.consent.authority(id,b.contents,b.generation)!==null
    if(input.kind==='open'||input.kind==='status')return result(authorized()?'ready':'locked',authorized())
    if(this.pending)return result('unavailable',authorized())
    this.pending=true
    const current=()=>this.consent.current(id)===revision&&this.binding(id)?.contents===b.contents&&this.binding(id)?.generation===b.generation&&this.digest===entry.digest
    try{
      if(input.kind==='enable'){
        if(authorized())return result('ready',true)
        const locale=this.snapshot().locale
        const dashboardVersion=registry.dashboard(entry.manifest.id,entry.digest)?.version??1
        const response=await dialog.showMessageBox(win,{type:'warning',title:companionText(locale,'title'),message:companionText(locale,'consent'),detail:companionText(locale,'consentDetail')+(dashboardVersion>=6?'\n'+inventoryText(locale,'automaticConsent')+'\n'+inventoryText(locale,'marketConsent')+'\n'+inventoryText(locale,'catalogConsent'):registry.dashboard(entry.manifest.id,entry.digest)?.version===5?'\n'+inventoryText(locale,'automaticConsent')+'\n'+inventoryText(locale,'marketConsent'):registry.dashboard(entry.manifest.id,entry.digest)?.version===4?'\n'+inventoryText(locale,'automaticConsent'):registry.dashboard(entry.manifest.id,entry.digest)?.version===3?'\n'+inventoryText(locale,'consent'):registry.dashboard(entry.manifest.id,entry.digest)?.version===2?'\n'+inventoryText(locale,'legacyConsent'):'')+(dashboardVersion>=7?'\n'+nativeAutomationText(locale,'consent'):'')+(dashboardVersion>=8?'\n'+nativeAutomationText(locale,'controlConsent'):'')+'\n'+liveText(locale,'consent')+'\n'+this.snapshot().accounts[id].name+'\n'+POKEIDLE_ORIGIN+'\n'+entry.manifest.version+'\n'+entry.digest,buttons:[companionText(locale,'cancel'),companionText(locale,'confirm')],defaultId:0,cancelId:0,noLink:true})
        if(response.response!==1||!current())return result('locked')
        await registry.enable(POKEIDLE_EXTENSION,id,POKEIDLE_ORIGIN,['panel.render','game.state.read'],entry.digest,current)
        this.denied.delete(id)
        if(!current()){await registry.revokeAccount(id);return result('unavailable')}
        return this.consent.allow(id,revision,b.contents,b.generation)?result('ready',true):result('unavailable')
      }
      if(!authorized())return result('locked')
      if(input.kind==='automationSet'){
        if((registry.dashboard(entry.manifest.id,entry.digest)?.version??0)<8||liveViews().get(id)?.visible!==false)return result('ready',true,null,'blocked')
        const locale=this.snapshot().locale,t=(key:Parameters<typeof nativeAutomationText>[1])=>nativeAutomationText(locale,key)
        const response=await dialog.showMessageBox(win,{type:'warning',title:t('changeTitle'),message:t(input.key)+' · '+t(input.desired?'on':'off'),detail:t('changeDetail')+'\n'+this.snapshot().accounts[id].name+'\n'+POKEIDLE_ORIGIN,buttons:[companionText(locale,'cancel'),t('apply')],defaultId:0,cancelId:0,noLink:true})
        if(response.response!==1)return result('ready',authorized(),null,'cancelled')
        if(!current()||!authorized()||liveViews().get(id)?.visible!==false)return result('unavailable',false,null,'blocked')
        const now=performance.now(),last=this.writeAttempts.get(b.contents)
        if(last!==undefined&&now-last<3000)return result('ready',true,null,'blocked')
        this.writeAttempts.set(b.contents,now)
        // One explicit native click only; no direct game protocol, no auto-retry.
        // Dispatch is not an acknowledgement. The operation may have happened even if the view is lost.
        let outcome:AutomationOutcome='uncertain'
        try{
          const observed=await b.contents.executeJavaScriptInIsolatedWorld(1001,[{code:nativeChangeSource(input.key,input.desired,input.expected)}],false)
          if(observed==='dispatched'||observed==='blocked')outcome=observed
        }catch{/* outcome remains uncertain */}
        if(!current()||!authorized())return result('unavailable',false,null,'uncertain')
        return result('ready',true,null,outcome)
      }
      const now=performance.now(),previous=this.attempts.get(b.contents)
      if(previous!==undefined&&now-previous<1000)return result('unavailable',true)
      this.attempts.set(b.contents,now)
      const version=registry.dashboard(entry.manifest.id,entry.digest)?.version??1
      const automatic=version>=4
      const authority=this.authority(id)
      if(!authority)return result('locked')
      const cacheBinding={accountId:id,generation:b.generation,digest:entry.digest,revision:authority.revision}
      const lastScan=this.scanAttempts.get(b.contents)
      this.scanRequested=automatic&&liveViews().get(id)?.visible===false&&(lastScan===undefined||now-lastScan>=INVENTORY_SCAN_INTERVAL)&&this.inventoryCache.begin(cacheBinding,now)
      if(this.scanRequested)this.scanAttempts.set(b.contents,now)
      const lastMarket=this.marketAttempts.get(b.contents)
      this.marketRequested=version>=5&&!this.scanRequested&&liveViews().get(id)?.visible===false&&(lastMarket===undefined||now-lastMarket>=MARKET_SCAN_INTERVAL)&&this.marketCache.begin(cacheBinding,now)
      if(this.marketRequested)this.marketAttempts.set(b.contents,now)
      const lease=this.broker.open(POKEIDLE_EXTENSION,id,entry.digest)
      try{
        const hud=await this.broker.read(lease)
        if(!current()||!authorized())return result('unavailable',this.consent.current(id)!==null&&!!this.authority(id))
        if(!automatic)return result(hud.status,true,hud)
        if(hud.hunt.status==='stale'||hud.hunt.status==='unavailable'){this.inventoryCache.clear();this.marketCache.clear();return result(hud.status,true,hud)}
        if(this.scanRequested)this.inventoryCache.accept(cacheBinding,hud.inventory??{status:'unavailable',rows:[]},performance.now())
        const sample=this.inventoryCache.get(cacheBinding,performance.now())
        if(this.marketRequested)this.marketCache.accept(cacheBinding,hud.market??{status:'unavailable',rows:[]},performance.now(),version>=6?hud.catalog:undefined)
        const market=version>=5?this.marketCache.get(cacheBinding,performance.now()):null
        return result(hud.status,true,Object.freeze({...hud,...(sample?{inventory:sample.inventory,inventoryAgeSeconds:sample.ageSeconds}:{}),...(market?{market:market.market,marketAgeSeconds:market.ageSeconds,...(market.catalog?{catalog:enrichCatalog(market.catalog,sample?.inventory)}:{})}:{})}))
      }finally{this.broker.close(lease)}
    }catch{if(this.scanRequested)this.inventoryCache.clear();if(this.marketRequested)this.marketCache.clear();return result('unavailable',this.consent.current(id)!==null&&!!this.authority(id))}
    finally{this.scanRequested=false;this.marketRequested=false;this.pending=false}
  }
}
