import type {PackagePolicy} from '@shared/marketplace/policy'
import type {MarketplaceInstallRequest} from '@shared/marketplace/request'
import type {MarketplaceCatalogService} from '../marketplace/service'
import {installFromMarketplace} from '../marketplace/transaction'
import {marketplaceText} from '@shared/marketplace/text'
import { dialog, type BrowserWindow } from 'electron'
import { extname } from 'node:path'
import type { WorkspaceSnapshot } from '../../shared/types'
import { extensionMatchesOrigin, isExtensionOrigin } from '../../shared/extensions/manifest'
import { extensionText } from '../../shared/extensions/centerText'
import { validateExtensionCommand, type CenterResult } from '../../shared/extensions/center'
import { ExtensionRegistry } from './registry'
import { AccountGenerations } from './accountGenerations'
import { CompanionPreview } from './pokeidle/companionPreview'
import { LiveCompanion } from './pokeidle/liveCompanion'
import { CompanionConsentStore,REFRESH_FILE } from './pokeidle/consentStore'
import type { WebContents } from 'electron'

function accountOrigin(snapshot:WorkspaceSnapshot,id:string):string|undefined {
  if(!Object.hasOwn(snapshot.accounts,id)) return undefined
  try {
    const origin=new URL(snapshot.accounts[id].homeUrl).origin
    return isExtensionOrigin(origin)?origin:undefined
  } catch {return undefined}
}

// The only public surface is the trusted-shell handler registered in main.
// Native dialogs retain the selected path and require explicit confirmation.
export class ExtensionCenter {
  private companion:CompanionPreview|null=null
  private readonly liveCompanion:LiveCompanion
  private liveVerification=false
  verificationEnableLive():void{
    if(!process.argv.includes('--verify-isolation')||process.env.IDLEPROJECT_VERIFY_RESULT!=='1')throw new Error('Verification required')
    this.companion?.invalidateAll();this.liveVerification=true
  }
  companionController(verifying:boolean){return this.registry?(verifying&&!this.liveVerification?this.companion:this.liveCompanion):null}
  verificationCompanion(id:string,contents:WebContents):void {
    if(!process.argv.includes('--verify-isolation')||process.env.IDLEPROJECT_VERIFY_RESULT!=='1'||!this.registry)throw new Error('Verification required')
    this.companion??=new CompanionPreview(this.registry,this.snapshot)
    this.companion.registerFixture(id,contents)
  }
  get verificationCompanionController(){return this.registry?this.companion:null}
  private busy=false
  private epoch=0
  // Static extension panel generations remain separate from the built-in Companion.
  private readonly generations=new AccountGenerations(()=>undefined)
  sessionChanged(id:string,url?:string):void {
    this.liveCompanion.sessionChanged(id,url)
    this.generations.invalidate(id)
    if(!url||this.snapshot().accounts[id]?.status!=='running')return
    try{const origin=new URL(url).origin;if(isExtensionOrigin(origin))this.generations.activate(id,origin)}catch{/* Fail closed. */}
  }
  invalidateLivePanel():void{this.liveCompanion.invalidateAll()}
  cancelPending():void {this.epoch++;this.companion?.invalidateAll();this.liveCompanion.invalidateAll()}
  invalidateAll():void {this.cancelPending();this.generations.invalidateAll()}
  private constructor(private registry:ExtensionRegistry|null,private readonly snapshot:()=>WorkspaceSnapshot,saved:CompanionConsentStore|null) {this.liveCompanion=new LiveCompanion(snapshot,registry,saved)}
  static async open(root:string,version:string,snapshot:()=>WorkspaceSnapshot,policy?:PackagePolicy) {
    const saved=await CompanionConsentStore.open(root,'refresh-preference-v1',REFRESH_FILE).catch(()=>null)
    try { return new ExtensionCenter(await ExtensionRegistry.open(root,version,id=>accountOrigin(snapshot(),id),policy),snapshot,saved) }
    catch { return new ExtensionCenter(null,snapshot,saved) }
  }
  supportPublicExtensions(){return this.registry?.supportPublicExtensions()??null}
  result(status:CenterResult['status']='ok'):CenterResult {
    const registry=this.registry
    if(!registry) return {status:'unavailable',entries:[]}
    const snapshot=this.snapshot()
    return {status,entries:registry.list().map(e=>{
      const panel=registry.panel(e.manifest.id,e.digest),dashboard=registry.dashboard(e.manifest.id,e.digest)
      const accounts=Object.keys(snapshot.accounts).filter(id=>{
        const origin=accountOrigin(snapshot,id)
        return origin!==undefined&&extensionMatchesOrigin(e.manifest,origin)
      }).map(id=>{
        const enabled=registry.authority(e.manifest.id,id)?.permissions.includes('panel.render')===true
        const live=this.generations.resolve(id)?.origin===accountOrigin(snapshot,id)&&snapshot.accounts[id].status==='running'
        return {id,enabled,live}
      })
      return {manifest:e.manifest,digest:e.digest,compatible:e.compatible,provenance:e.provenance,blocked:e.blocked,hasPanel:panel!==null||dashboard!==null,dashboard,panel:e.compatible&&accounts.some(a=>a.enabled&&a.live)?panel:null,accounts}
    })}
  }
  async marketplaceInstall(request:MarketplaceInstallRequest,service:MarketplaceCatalogService,host:string,window:BrowserWindow,allowed:()=>boolean):Promise<CenterResult>{
    const registry=this.registry
    if(!registry||this.busy||!allowed())return this.result('failed')
    this.busy=true
    const epoch=this.epoch,locale=this.snapshot().locale
    const t=(key:Parameters<typeof extensionText>[1])=>extensionText(locale,key)
    const m=(key:Parameters<typeof marketplaceText>[1])=>marketplaceText(locale,key)
    const active=()=>this.epoch===epoch&&this.registry===registry&&allowed()&&!window.isDestroyed()&&!window.webContents.isCrashed()
    try{
      const status=await installFromMarketplace({request,service,registry,host,active,beforeCommit:()=>this.liveCompanion.invalidateAll(),confirm:async(selection,review)=>{
        if(!active())return false
        const manifest=review.manifest
        const detail=[manifest.id,manifest.version,manifest.name[locale]??manifest.name.en,manifest.description[locale]??manifest.description.en,
          m('publisher')+': '+selection.publisher.githubLogin+' ('+m(selection.publisher.namespace==='idleproject'?'official':'community')+')',
          t('scope')+': '+(manifest.scope.kind==='universal'?t('all'):manifest.scope.origins.join(', ')),
          t('requested')+': '+(manifest.permissions.join(', ')||t('none')),
          m('digest')+': '+review.digest,...(selection.legacyMigration?[m('migrationWarning'),m('version')+': '+review.previousManifest?.version,m('digest')+': '+review.previousDigest]:[]),m('installWarning')].join('\n')
        const response=await dialog.showMessageBox(window,{type:'warning',title:m('marketplace'),message:m(selection.legacyMigration?'migrationAction':review.previousDigest?'updateAction':'installAction'),detail,buttons:[t('cancel'),t('confirm')],defaultId:0,cancelId:0,noLink:true})
        return response.response===1&&active()
      }})
      return this.result(status)
    }catch{return this.result('failed')}
    finally{this.busy=false}
  }
  async command(input:unknown,window:BrowserWindow,allowed:()=>boolean):Promise<CenterResult> {
    if(!validateExtensionCommand(input)) throw new Error('Invalid extension command')
    if(!this.registry) return this.result()
    if(input.kind==='list') return this.result()
    if(this.busy||!allowed()) return this.result('failed')
    this.busy=true
    const registry=this.registry
    const locale=this.snapshot().locale
    const t=(key:Parameters<typeof extensionText>[1])=>extensionText(locale,key)
    const epoch=this.epoch
    const active=()=>this.epoch===epoch&&this.registry===registry&&allowed()&&!window.isDestroyed()&&!window.webContents.isCrashed()
    const confirm=async(message:string,detail:string)=>{
      if(!active()) return false
      const response=await dialog.showMessageBox(window,{type:'warning',title:t('title'),message,detail,buttons:[t('cancel'),t('confirm')],defaultId:0,cancelId:0,noLink:true})
      return response.response===1&&active()
    }
    try {
      if(input.kind==='pick'){
        const picked=await dialog.showOpenDialog(window,{title:t('review'),properties:['openFile'],filters:[{name:'IdleProject (.idleext)',extensions:['idleext']}]})
        const path=picked.filePaths[0]
        if(picked.canceled||!path||!active()) return this.result('cancelled')
        if(extname(path).toLowerCase()!=='.idleext') return this.result('failed')
        const review=await registry.review(path), m=review.manifest
        const detail=[m.id,m.version, m.name[locale]??m.name.en,m.description[locale]??m.description.en,
          t('scope')+': '+(m.scope.kind==='universal'?t('all'):m.scope.origins.join(', ')),
          t('requested')+': '+(m.permissions.join(', ')||t('none')),t('reviewWarning')].join('\n')
        if(!await confirm(review.previousDigest?t('update'):t('review'),detail)) return this.result('cancelled')
        this.liveCompanion.invalidateAll()
        await registry.install(path,{digest:review.digest,previousDigest:review.previousDigest},active)
      } else if(input.kind==='remove'){
        const e=registry.list().find(e=>e.manifest.id===input.id&&e.digest===input.digest)
        if(!e) return this.result('failed')
        if(!await confirm(t('removeWarning'),e.manifest.id+' '+e.manifest.version)) return this.result('cancelled')
        this.liveCompanion.invalidateAll()
        await registry.uninstall(input.id,input.digest,active)
      } else if(input.kind==='enable'){
        const origin=accountOrigin(this.snapshot(),input.accountId)
        const e=registry.list().find(e=>e.manifest.id===input.id&&e.digest===input.digest)
        if(!origin||!e?.compatible||!extensionMatchesOrigin(e.manifest,origin)||(!registry.panel(input.id,input.digest)&&!registry.dashboard(input.id,input.digest))) return this.result('failed')
        if(!await confirm(t('enableWarning'),e.manifest.id+'\n'+this.snapshot().accounts[input.accountId].name+'\n'+input.accountId+'\n'+origin+'\npanel.render')) return this.result('cancelled')
        if(accountOrigin(this.snapshot(),input.accountId)!==origin) return this.result('failed')
        await registry.enable(input.id,input.accountId,origin,['panel.render'],input.digest,active)
      } else if(input.kind==='disable'){
        if(!registry.list().some(e=>e.manifest.id===input.id&&e.digest===input.digest)) return this.result('failed')
        this.liveCompanion.invalidateAccount(input.accountId)
        await registry.disable(input.id,input.accountId)
      }
      return this.result()
    } catch {return this.result('failed')}
    finally {this.busy=false}
  }
  async revokeAccount(id:string):Promise<void>{
    this.epoch++
    this.companion?.invalidateAccount(id)
    await this.liveCompanion.revokeSaved(id)
    this.generations.invalidate(id)
    const registry=this.registry
    if(!registry) throw new Error('Extension registry unavailable')
    if(!this.busy&&!registry.hasUnpersistedRevocations&&!registry.list().some(e=>e.consents.some(c=>c.accountId===id))) return
    try{await registry.revokeAccount(id)}catch{this.registry=null;throw new Error('Extension registry unavailable')}
  }
  async revokeAll():Promise<void>{
    this.invalidateAll()
    await this.liveCompanion.revokeAllSaved()
    const registry=this.registry
    if(!registry) throw new Error('Extension registry unavailable')
    if(!this.busy&&!registry.hasUnpersistedRevocations&&!registry.list().some(e=>e.consents.length)) return
    try{await registry.revokeAll()}catch{this.registry=null;throw new Error('Extension registry unavailable')}
  }
}
