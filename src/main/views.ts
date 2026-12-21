import { BrowserWindow, WebContentsView, session, webContents, type Session, type WebContents } from 'electron'
import iconPath from '../../assets/icon.png?asset'
import { partitionForAccount } from '@shared/partition'
import { isWebUrl } from '@shared/security'
import { isNavigationFailure } from '@shared/resilience'
import { sameRect, sameOrder } from '@shared/performance'
import { recordDiagnostic } from './diagnostics'
import { configureGameContents, configureSessionPolicy } from './securityPolicy'
import type { Account, NavigationState, Rect, StageReport, WorkspaceSnapshot } from '@shared/types'
import { attachAccountLoop } from './accountLoop'
import {isBrowserAccountId} from '@shared/browserExtensions/contract'
import type {BrowserExtensionLifecycle,BrowserViewBinding} from './browserExtensions/lifecycle'
import type {BrowserPreparation,BrowserRecoveryTicket,PreferenceReopen} from './browserExtensions/coordinator'
import {bindNativeBrowserView} from './browserExtensions/native'

type LiveView = {
  accountId: string
  view: WebContentsView
  poppedOut: BrowserWindow | null
  lastActivityAt: number | null
  lastBounds: Rect | null
  crashed: boolean
  visible: boolean
  muted: boolean
  zoomFactor: number
  browserExtension?: {manager:BrowserExtensionLifecycle;binding:BrowserViewBinding}
  browserExtensionOpening?:boolean
}

const live = new Map<string, LiveView>()
type BrowserOpenBoundary=Readonly<{
  needsBoundary(accountId:string,url:string):boolean
  prepareBoundary(binding:BrowserViewBinding,url:string):Promise<void>
  prepareView(binding:BrowserViewBinding,url:string,ticket?:BrowserRecoveryTicket):Promise<BrowserPreparation>
  canRecover(ticket:BrowserRecoveryTicket):boolean
}>
let wantedBrowserAccounts:Readonly<Record<string,Account>>={}
const browserRecoveryPending=new Map<string,object>()
let browserExtensionLifecycle:BrowserExtensionLifecycle|null=null
let browserOpenBoundary:BrowserOpenBoundary|null=null
const blockedBrowserAccounts=new Set<string>()
// Native destruction can settle asynchronously after a view leaves the map.
// Keep only weak ownership so repeated invalidation can safely request close.
const retiringBrowserDocuments=new WeakMap<BrowserViewBinding,WebContents>()
/** Main-only binding; no production registry is configured until separately reviewed. */
export function setBrowserExtensionLifecycle(manager:BrowserExtensionLifecycle|null,boundary:BrowserOpenBoundary|null=null):void {
  if(live.size||browserExtensionLifecycle&&!browserExtensionLifecycle.idle())throw Error('Browser extension sessions still owned')
  if(boundary&&!manager)throw Error('Browser extension boundary requires lifecycle')
  browserExtensionLifecycle=manager;browserOpenBoundary=boundary
  blockedBrowserAccounts.clear();browserRecoveryPending.clear();wantedBrowserAccounts={}
}
const knownCacheSessions = new Map<string, Session>()
const cacheActivity = new WeakMap<Session, { downloads: number; workerSeen: boolean }>()

/** Track only sessions actually acquired by the trusted game view path.
 * Never create a new Chromium partition to inspect its cache. */
function rememberCacheSession(id: string, ses: Session): void {
  knownCacheSessions.set(id, ses)
  if (cacheActivity.has(ses)) return
  const activity = { downloads: 0, workerSeen: false }
  cacheActivity.set(ses, activity)
  try {
    ses.on('will-download', (_event, item) => {
      activity.downloads++
      item.once('done', (_event, state) => {
        if (state === 'completed' || state === 'cancelled') activity.downloads--
        // Interrupted downloads may resume; keep the session conservatively excluded.
      })
    })
    activity.workerSeen = Object.keys(ses.serviceWorkers.getAllRunning()).length > 0
    ses.serviceWorkers.on('registration-completed', () => { activity.workerSeen = true })
    ses.serviceWorkers.on('running-status-changed', () => { activity.workerSeen = true })
  } catch { activity.workerSeen = true } // Tracking unavailable: game still works, maintenance disabled.
}

export function forgetCacheSession(id: string): void { knownCacheSessions.delete(id) }
export function forgetAllCacheSessions(): void { knownCacheSessions.clear() }

export function ownedIdleCacheSession(id: string): Session | null {
  const ses = knownCacheSessions.get(id)
  const activity = ses && cacheActivity.get(ses)
  if (!ses || !activity || live.has(id) || activity.downloads || activity.workerSeen || browserExtensionLifecycle&&!browserExtensionLifecycle.canReleaseAccount(id)) return null
  try {
    if (!ses.isPersistent() || !ses.storagePath || Object.keys(ses.serviceWorkers.getAllRunning()).length || browserExtensionLifecycle&&ses.extensions.getAllExtensions().length) return null
    if (webContents.getAllWebContents().some(contents => !contents.isDestroyed() && contents.session === ses)) return null
    if (BrowserWindow.getAllWindows().some(win => !win.isDestroyed() && win.webContents.session === ses)) return null
    return ses
  } catch { return null }
}
let failNextView=false
/** Internal isolated restart fixture only; never exposed through IPC. */
export function failNextViewForVerification():void {
  if(!process.argv.includes('--verify-isolation') || !process.argv.includes('--verify-catalog-restart-seed') || process.env.IDLEPROJECT_VERIFY_RESULT!=='1') throw Error('Verification required')
  failNextView=true
}

let chromeWindow: BrowserWindow | null = null
let latestStage: StageReport | null = null
let onNavigation: ((nav: NavigationState) => void) | null = null
let onActivity: ((accountId: string, at: number) => void) | null = null
let onCrash: ((accountId: string) => void) | null = null
let onLoadFailure: ((accountId: string) => void) | null = null
let onLoadSuccess: ((accountId: string) => void) | null = null
let onSessionChanged: ((accountId: string, url?: string) => void) | null = null

function loadFailed(accountId: string, code?: number): void {
  recordDiagnostic('game-load-failed', code)
  onLoadFailure?.(accountId)
}

function navigationAllowed(item:LiveView,url:string):boolean {
  if(item.crashed||item.browserExtensionOpening)return false
  const ext=item.browserExtension
  return !ext||ext.manager.allowNavigation(ext.binding,url)
}

function retireBrowserExtension(item:LiveView):void {
  const ext=item.browserExtension
  if(ext)ext.manager.retire(ext.binding)
}

function blockBrowserExtension(item:LiveView):void {
  if(live.get(item.accountId)!==item||item.crashed)return
  item.crashed=true
  blockedBrowserAccounts.add(item.accountId)
  setVisible(item,false)
  const contents=item.view.webContents
  if(contents&&!contents.isDestroyed())contents.stop()
  destroyView(item.accountId)
  loadFailed(item.accountId)
}

function loadGame(accountId: string, contents: WebContents, url: string): void {
  const item=live.get(accountId)
  if(item&&!navigationAllowed(item,url))return
  void contents.loadURL(url).catch((error: unknown) => {
    if (!contents.isDestroyed() && typeof (error as { errno?: unknown })?.errno !== 'number') loadFailed(accountId)
  })
}

function setVisible(item: LiveView, visible: boolean): void {
  if (item.visible === visible) return
  item.view.setVisible(visible)
  item.visible = visible
}

function setBounds(item: LiveView, bounds: Rect): void {
  if (sameRect(item.lastBounds, bounds)) return
  item.view.setBounds(bounds)
  item.lastBounds = bounds
}

function emitNav(accountId: string, contents: WebContents): void {
  onNavigation?.({
    accountId,
    url: contents.getURL(),
    title: contents.getTitle(),
    canGoBack: contents.navigationHistory.canGoBack(),
    canGoForward: contents.navigationHistory.canGoForward()
  })
}

function touch(accountId: string): void {
  const item = live.get(accountId)
  if (!item) {
    return
  }
  const at = Date.now()
  item.lastActivityAt = at
  onActivity?.(accountId, at)
}

function attachSessionHandlers(account: Account, contents: WebContents): void {
  const item=live.get(account.id)
  const ext=item?.browserExtension
  configureGameContents(contents, account.name, () => chromeWindow,false,ext&&item?{
    allowMainNavigation:url=>navigationAllowed(item,url),
    allowPopup:()=>!item.crashed&&!item.browserExtensionOpening&&ext.manager.allowPopup(ext.binding)
  }:undefined)
  if(ext&&item){
    const audit=()=>{
      if(live.get(account.id)===item&&!contents.isDestroyed()&&!navigationAllowed(item,contents.getURL()))blockBrowserExtension(item)
    }
    contents.on('did-navigate',audit)
    contents.on('did-navigate-in-page',(_event,_url,isMainFrame)=>{if(isMainFrame)audit()})
    contents.on('destroyed',()=>ext.manager.retire(ext.binding))
  }

  const current=()=>live.get(account.id)?.view.webContents===contents && !contents.isDestroyed()
  contents.on('did-start-navigation', details => { if(details.isMainFrame && current()) onSessionChanged?.(account.id) })
  contents.on('did-navigate', () => {if(current()&&!live.get(account.id)?.crashed)emitNav(account.id, contents)})
  contents.on('did-navigate-in-page', (_event,_url,isMainFrame) => {
    if(!current()||live.get(account.id)?.crashed)return
    if(isMainFrame)onSessionChanged?.(account.id,contents.getURL())
    emitNav(account.id, contents)
  })
  contents.on('page-title-updated', () => {if(current()&&!live.get(account.id)?.crashed)emitNav(account.id, contents)})
  contents.on('did-finish-load', () => {
    const item = live.get(account.id)
    if (!item || item.view.webContents !== contents || item.crashed) return
    // Chromium can change its origin-scoped zoom on navigation.
    if (Math.abs(contents.getZoomFactor() - item.zoomFactor) > 0.001) contents.setZoomFactor(item.zoomFactor)
    emitNav(account.id, contents)
    onSessionChanged?.(account.id,contents.getURL())
    onLoadSuccess?.(account.id)
  })
  contents.on('before-input-event', () => touch(account.id))
  attachAccountLoop(contents, 'game')
  contents.on('media-started-playing', () => touch(account.id))
  contents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
    if (isNavigationFailure(code, isMainFrame) && live.get(account.id)?.view.webContents === contents) {onSessionChanged?.(account.id);loadFailed(account.id, code)}
  })
  contents.on('render-process-gone', (_event, details) => {
    const item = live.get(account.id)
    if (!item || item.view.webContents !== contents || item.crashed) return
    item.crashed = true
    retireBrowserExtension(item)
    onSessionChanged?.(account.id)
    setVisible(item, false)
    recordDiagnostic('game-crash', details.exitCode)
    onCrash?.(account.id)
  })
}

/** One bounded recovery; never recreate a different account or stale intent.
 * The retired native document must actually be gone before a fresh view. */
function recoverBrowserView(item:LiveView,account:Account,url:string,ticket:BrowserRecoveryTicket,boundary:BrowserOpenBoundary):void{
  if(live.get(account.id)!==item||!item.browserExtension||!chromeWindow||chromeWindow.isDestroyed())return
  const owner=chromeWindow,token={},identity={tabId:account.tabId,homeUrl:account.homeUrl,url:account.url}
  const id=account.id
  browserRecoveryPending.set(id,token)
  try{retireBrowserExtensionDocument(item.browserExtension.binding)}catch{browserRecoveryPending.delete(id);loadFailed(id);return}
  const current=()=>{
    const next=wantedBrowserAccounts[id]
    return browserRecoveryPending.get(id)===token&&browserOpenBoundary===boundary&&chromeWindow===owner&&!owner.isDestroyed()&&
      !live.has(id)&&blockedBrowserAccounts.has(id)&&next?.status==='running'&&next.tabId===identity.tabId&&next.homeUrl===identity.homeUrl&&next.url===identity.url?next:null
  }
  void (async()=>{
    const deadline=performance.now()+8000
    while(current()&&ticket.original.isAlive()&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,25))
    const next=current()
    if(!next)return
    if(!boundary.canRecover(ticket)){loadFailed(id);return}
    browserRecoveryPending.delete(id);blockedBrowserAccounts.delete(id)
    let replacement:LiveView|undefined
    try{
      replacement=createView(next,url,ticket);owner.contentView.addChildView(replacement.view)
      if(next.poppedOut)popOut(next)
      if(latestStage)applyStage(latestStage)
    }catch{
      if(replacement)destroyView(id)
      blockedBrowserAccounts.add(id);loadFailed(id)
    }
  })().catch(()=>{if(current())loadFailed(id)}).finally(()=>{if(browserRecoveryPending.get(id)===token)browserRecoveryPending.delete(id)})
}

function createView(account: Account, initialUrl?: string,recovery?:BrowserRecoveryTicket): LiveView {
  const ses = session.fromPartition(partitionForAccount(account.id), { cache: true })
  rememberCacheSession(account.id, ses)
  configureSessionPolicy(ses, true)
  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      backgroundThrottling: false,
      spellcheck: false
    }
  })
  try {
    if(failNextView){failNextView=false;throw Error('Synthetic native creation failure')}
    view.setVisible(false)
    view.webContents.setBackgroundThrottling(false)
    view.webContents.setAudioMuted(account.muted)
    view.webContents.setZoomFactor(account.zoomFactor)
    const item: LiveView = {
      accountId: account.id,
      view,
      poppedOut: null,
      lastActivityAt: null,
      lastBounds: null,
      crashed: false,
      visible: false,
      muted: account.muted,
      zoomFactor: account.zoomFactor
    }
    live.set(account.id, item)
    const firstUrl=initialUrl ?? account.url
    const manager=browserExtensionLifecycle
    if(manager&&isBrowserAccountId(account.id)){
      const binding=bindNativeBrowserView(account.id,view.webContents,
        ()=>live.get(account.id)===item&&!view.webContents.isDestroyed(),
        ()=>item.poppedOut?.webContents??null)
      item.browserExtension={manager,binding}
      attachSessionHandlers(account,view.webContents)
      if(!isWebUrl(firstUrl))throw Error('Invalid browser extension target')
      const boundary=browserOpenBoundary
      const prepare=()=>{
        if(live.get(account.id)!==item||view.webContents.isDestroyed())return
        if(!recovery&&!manager.needsPreparation(account.id,firstUrl)){
          item.browserExtensionOpening=false
          if(!navigationAllowed(item,firstUrl))throw Error('Unexpected occupied browser extension session')
          loadGame(account.id,view.webContents,firstUrl)
        }else{
          item.browserExtensionOpening=true
          const pending:Promise<BrowserPreparation>=boundary?boundary.prepareView(binding,firstUrl,recovery):manager.prepare(binding,firstUrl).then(status=>({status}))
          void pending.then(result=>{
            if(live.get(account.id)!==item||view.webContents.isDestroyed())return
            if(result.status==='retry'){
              if(boundary&&!recovery)recoverBrowserView(item,account,firstUrl,result.ticket,boundary)
              else blockBrowserExtension(item)
              return
            }
            item.browserExtensionOpening=false
            if(result.status==='blocked'||!navigationAllowed(item,firstUrl)){blockBrowserExtension(item);return}
            loadGame(account.id,view.webContents,firstUrl)
          }).catch(()=>blockBrowserExtension(item))
        }
      }
      if(!recovery&&boundary?.needsBoundary(account.id,firstUrl)){
        item.browserExtensionOpening=true
        void boundary.prepareBoundary(binding,firstUrl).then(prepare).catch(()=>blockBrowserExtension(item))
      }else prepare()
    }else{
      attachSessionHandlers(account,view.webContents)
      if(manager&&ses.extensions.getAllExtensions().length)throw Error('Unexpected extension in legacy partition')
      if (isWebUrl(firstUrl)) loadGame(account.id, view.webContents, firstUrl)
    }
    return item
  } catch(error) {
    const failed=live.get(account.id)
    if(failed)retireBrowserExtension(failed)
    live.delete(account.id)
    if (!view.webContents.isDestroyed()) view.webContents.close({waitForBeforeUnload:false})
    throw error
  }
}

function destroyView(accountId: string): void {
  const item = live.get(accountId)
  if (!item) {
    return
  }
  const contents=item.view.webContents
  const binding=item.browserExtension?.binding
  if(binding&&contents&&!contents.isDestroyed())retiringBrowserDocuments.set(binding,contents)
  retireBrowserExtension(item)
  live.delete(accountId)
  onSessionChanged?.(accountId)
  if (item.poppedOut && !item.poppedOut.isDestroyed()) {
    item.poppedOut.contentView.removeChildView(item.view)
    item.poppedOut.destroy()
  }
  if (chromeWindow && !chromeWindow.isDestroyed()) {
    chromeWindow.contentView.removeChildView(item.view)
  }
  if (contents&&!contents.isDestroyed()) {
    contents.close({ waitForBeforeUnload: false })
  }
}

/** Capture a one-shot ordinary preference reopen before synchronous teardown.
 * Only the coordinator can finish it after durable settlement. All destructive
 * paths use retireBrowserExtensionDocument directly, without this capability. */
export function prepareBrowserPreferenceReopen(binding:BrowserViewBinding,workspaceAllowed:()=>boolean):PreferenceReopen|null{
  const id=binding.accountId,item=live.get(id),account=wantedBrowserAccounts[id],owner=chromeWindow,manager=browserExtensionLifecycle
  if(!item||item.crashed||item.browserExtension?.binding!==binding||!manager||!owner||owner.isDestroyed()||
    account?.status!=='running'||!isWebUrl(account.url)||!workspaceAllowed())return null
  const token={},identity={tabId:account.tabId,homeUrl:account.homeUrl,url:account.url}
  browserRecoveryPending.set(id,token)
  const cancel=()=>{if(browserRecoveryPending.get(id)===token)browserRecoveryPending.delete(id)}
  const current=()=>{
    const next=wantedBrowserAccounts[id]
    return browserRecoveryPending.get(id)===token&&browserExtensionLifecycle===manager&&chromeWindow===owner&&!owner.isDestroyed()&&
      workspaceAllowed()&&!live.has(id)&&blockedBrowserAccounts.has(id)&&next?.status==='running'&&next.tabId===identity.tabId&&
      next.homeUrl===identity.homeUrl&&next.url===identity.url?next:null
  }
  const released=()=>!binding.isAlive()&&manager.canReleaseAccount(id)&&binding.runtime.list().length===0&&
    webContents.getAllWebContents().every(contents=>contents.isDestroyed()||contents.session!==binding.runtime.key)
  return {cancel,finish:async allowed=>{
    try{
      const deadline=performance.now()+8000
      while(current()&&allowed()&&!released()&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,25))
      const next=current()
      if(!next||!allowed())return
      if(!released()){loadFailed(id);return}
      cancel();blockedBrowserAccounts.delete(id)
      let replacement:LiveView|undefined
      try{
        replacement=createView(next);owner.contentView.addChildView(replacement.view)
        if(next.poppedOut)popOut(next)
        if(latestStage)applyStage(latestStage)
      }catch{
        if(replacement)destroyView(id)
        blockedBrowserAccounts.add(id);loadFailed(id)
      }
    }finally{cancel()}
  }}
}

/** Synchronously request teardown of the exact native document. Only an explicit
 * separate capability may permit automatic recreation after durable settlement. */
export function retireBrowserExtensionDocument(binding:BrowserViewBinding):void {
  const item=live.get(binding.accountId)
  if(item?.browserExtension?.binding!==binding){
    if(!binding.isAlive())return
    const prior=retiringBrowserDocuments.get(binding)
    if(!prior||prior.isDestroyed())throw Error('Stale browser extension document')
    prior.close({waitForBeforeUnload:false});return
  }
  blockedBrowserAccounts.add(binding.accountId)
  item.crashed=true
  const contents=item.view.webContents
  if(contents&&!contents.isDestroyed())retiringBrowserDocuments.set(binding,contents)
  try{setVisible(item,false);destroyView(binding.accountId)}finally{
    // Even a detach/callback failure must request destruction of the captured
    // document; the coordinator separately handles fatal teardown and quarantine.
    if(contents&&!contents.isDestroyed())contents.close({waitForBeforeUnload:false})
  }
}

export function setChromeWindow(win: BrowserWindow | null): void {
  chromeWindow = win
}

export function setViewCallbacks(callbacks: {
  navigation?: (nav: NavigationState) => void
  activity?: (accountId: string, at: number) => void
  crash?: (accountId: string) => void
  loadFailure?: (accountId: string) => void
  loadSuccess?: (accountId: string) => void
  sessionChanged?: (accountId: string, url?: string) => void
}): void {
  onNavigation = callbacks.navigation ?? null
  onActivity = callbacks.activity ?? null
  onCrash = callbacks.crash ?? null
  onLoadFailure = callbacks.loadFailure ?? null
  onLoadSuccess = callbacks.loadSuccess ?? null
  onSessionChanged = callbacks.sessionChanged ?? null
}

export function liveViews(): Map<string, LiveView> {
  return live
}

export function stageOverlayOpen(): boolean {
  return latestStage?.overlayOpen === true
}

export function stageChromeEditable(): boolean {
  return latestStage?.chromeEditable === true
}

export function hideEmbeddedViews(): void {
  latestStage = null
  for (const item of live.values()) {
    if (!item.poppedOut) setVisible(item, false)
  }
}

export function applyStage(report: StageReport): void {
  latestStage = report
  const panels = new Map(report.panels.map(panel => [panel.accountId, panel]))
  const ordered: WebContentsView[] = []
  const parent = chromeWindow && !chromeWindow.isDestroyed() ? chromeWindow.contentView : null
  for (const [accountId, item] of live) {
    if (item.crashed) { setVisible(item, false); continue }
    if (item.poppedOut) { setVisible(item, true); continue }
    const panel = panels.get(accountId)
    const bounds = panel?.contents
    const valid = Boolean(parent && bounds && bounds.width >= 8 && bounds.height >= 8)
    setVisible(item, valid && !report.overlayOpen)
    if (!valid || !bounds) continue
    setBounds(item, bounds)
    ordered.push(item.view)
  }
  // addChildView on an already attached child changes its stacking order. Only do this
  // when the desired suffix differs; preserve the previous live-map stacking policy.
  if (parent && ordered.length && !sameOrder(parent.children.slice(-ordered.length), ordered)) {
    for (const view of ordered) parent.addChildView(view)
  }
}

export function syncViews(snapshot: WorkspaceSnapshot, initialUrls?: ReadonlyMap<string,string>, launchTarget?: string): string | undefined {
  let failed: string | undefined
  if (!chromeWindow || chromeWindow.isDestroyed()) {
    return
  }
  const wanted = new Set(
    Object.values(snapshot.accounts)
      .filter((account) => account.status === 'running')
      .map((account) => account.id)
  )

  if(browserExtensionLifecycle)wantedBrowserAccounts=snapshot.accounts
  for(const id of blockedBrowserAccounts)if(!wanted.has(id)){blockedBrowserAccounts.delete(id);browserRecoveryPending.delete(id)}
  for (const id of live.keys()) {
    if (!wanted.has(id)) {
      destroyView(id)
    }
  }

  for (const account of Object.values(snapshot.accounts)) {
    if (account.status !== 'running'||blockedBrowserAccounts.has(account.id)) {
      continue
    }
    let item = live.get(account.id)
    if (!item) {
      try {
        item = createView(account,initialUrls?.get(account.id))
        chromeWindow.contentView.addChildView(item.view)
      } catch(error) {
        if(item) {
          retireBrowserExtension(item)
          live.delete(account.id)
          try { chromeWindow.contentView.removeChildView(item.view) }
          finally { if(!item.view.webContents.isDestroyed()) item.view.webContents.close({waitForBeforeUnload:false}) }
        }
        if(account.id!==launchTarget) throw error
        failed=account.id
        continue
      }
    }
    if (item.crashed) continue
    if (!item.view.webContents.isDestroyed()) {
      if (item.muted !== account.muted) {
        item.view.webContents.setAudioMuted(account.muted)
        item.muted = account.muted
      }
      if (item.zoomFactor !== account.zoomFactor) {
        item.view.webContents.setZoomFactor(account.zoomFactor)
        item.zoomFactor = account.zoomFactor
      }
    }
    if (account.poppedOut && !item.poppedOut) {
      popOut(account)
    }
    if (!account.poppedOut && item.poppedOut) {
      popIn(account.id)
    }
  }

  if (latestStage) {
    applyStage(latestStage)
  }
  return failed
}

export function restartView(account: Account): void {
  browserRecoveryPending.delete(account.id)
  if(browserExtensionLifecycle)wantedBrowserAccounts={...wantedBrowserAccounts,[account.id]:account}
  blockedBrowserAccounts.delete(account.id)
  destroyView(account.id)
  if (!chromeWindow || chromeWindow.isDestroyed()) {
    return
  }
  const item = createView(account)
  chromeWindow.contentView.addChildView(item.view)
  if (account.poppedOut) popOut(account)
  if (latestStage) applyStage(latestStage)
}

export function navigate(accountId: string, command: 'back' | 'forward' | 'reload' | 'home' | 'load', url?: string): void {
  const item = live.get(accountId)
  if (!item || item.crashed || item.view.webContents.isDestroyed()) {
    return
  }
  const contents = item.view.webContents
  if (command === 'back' && contents.navigationHistory.canGoBack()) {
    const target=contents.navigationHistory.getEntryAtIndex(contents.navigationHistory.getActiveIndex()-1)?.url
    if(target&&navigationAllowed(item,target))contents.navigationHistory.goBack()
    return
  }
  if (command === 'forward' && contents.navigationHistory.canGoForward()) {
    const target=contents.navigationHistory.getEntryAtIndex(contents.navigationHistory.getActiveIndex()+1)?.url
    if(target&&navigationAllowed(item,target))contents.navigationHistory.goForward()
    return
  }
  if (command === 'reload') {
    if(navigationAllowed(item,contents.getURL()))contents.reload()
    return
  }
  if (command === 'home' || command === 'load') {
    if (url && isWebUrl(url)) {
      loadGame(accountId, contents, url)
    }
  }
}

export function popOut(account: Account): void {
  const item = live.get(account.id)
  if (!item || item.poppedOut || item.crashed || item.view.webContents.isDestroyed()) {
    return
  }
  if (chromeWindow && !chromeWindow.isDestroyed()) {
    chromeWindow.contentView.removeChildView(item.view)
  }
  const pop = new BrowserWindow({
    width: 1100,
    height: 740,
    title: `${account.name} · ${account.url}`,
    icon: iconPath,
    backgroundColor: '#161218',
    webPreferences: {
      session: item.view.webContents.session,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      backgroundThrottling: false
    }
  })
  if(item.browserExtension){
    // The pop-out host must remain blank. The game document is the existing child.
    pop.webContents.on('will-frame-navigate',event=>event.preventDefault())
    pop.webContents.on('will-redirect',event=>event.preventDefault())
    pop.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    pop.webContents.on('did-navigate',()=>{if(!pop.isDestroyed())blockBrowserExtension(item)})
  }
  pop.contentView.addChildView(item.view)
  const bounds = pop.getContentBounds()
  setBounds(item, { x: 0, y: 0, width: bounds.width, height: bounds.height })
  setVisible(item, !item.crashed)
  item.poppedOut = pop
  pop.on('resize', () => {
    if (pop.isDestroyed()) {
      return
    }
    const next = pop.getContentBounds()
    setBounds(item, { x: 0, y: 0, width: next.width, height: next.height })
  })
  pop.on('closed', () => {
    item.poppedOut = null
    item.lastBounds = null
  })
}

export function popIn(accountId: string): void {
  const item = live.get(accountId)
  if (!item?.poppedOut) {
    return
  }
  const pop = item.poppedOut
  item.poppedOut = null
  item.lastBounds = null
  if (!pop.isDestroyed()) {
    pop.contentView.removeChildView(item.view)
    pop.destroy()
  }
  if (chromeWindow && !chromeWindow.isDestroyed()) {
    chromeWindow.contentView.addChildView(item.view)
  }
  if (latestStage) {
    applyStage(latestStage)
  }
}

export async function clearAccountSession(accountId: string): Promise<void> {
  const item = live.get(accountId)
  if(browserExtensionLifecycle&&!browserExtensionLifecycle.canReleaseAccount(accountId))throw Error('Browser extension view must be retired before session clear')
  const ses = item&&!item.view.webContents.isDestroyed()?item.view.webContents.session:session.fromPartition(partitionForAccount(accountId))
  if(browserExtensionLifecycle&&ses.extensions.getAllExtensions().length)throw Error('Browser extension session still occupied')
  await ses.clearCache()
  await ses.clearStorageData()
  if (item && !item.crashed && !item.view.webContents.isDestroyed()) {
    if(navigationAllowed(item,item.view.webContents.getURL()))item.view.webContents.reload()
  }
}

export async function wipeRemovedAccountSession(accountId:string):Promise<void>{
  if(live.has(accountId)||browserExtensionLifecycle&&!browserExtensionLifecycle.canReleaseAccount(accountId))throw new Error('Removed account still running')
  const ses=session.fromPartition(partitionForAccount(accountId))
  if(browserExtensionLifecycle&&ses.extensions.getAllExtensions().length)throw Error('Browser extension session still occupied')
  // Close OAuth/game popups sharing only this account's partition before wiping.
  for(const win of BrowserWindow.getAllWindows()){
    if(!win.isDestroyed()&&win.webContents.session===ses)win.destroy()
  }
  await ses.closeAllConnections()
  const results=await Promise.allSettled([ses.clearStorageData(),ses.clearCache(),ses.clearAuthCache()])
  ses.flushStorageData()
  await ses.cookies.flushStore()
  if(results.some(r=>r.status==='rejected'))throw new Error('Session cleanup failed')
}

export async function flushAll(includeClosed=false): Promise<void> {
  const sessions = new Set(
    [...live.values()]
      .filter((item) => !item.view.webContents.isDestroyed())
      .map((item) => item.view.webContents.session)
  )
  // A coordinator may already have destroyed its managed views on shutdown.
  if(includeClosed)for(const ses of knownCacheSessions.values())sessions.add(ses)
  await Promise.all(
    [...sessions].map(async (ses) => {
      ses.flushStorageData()
      await ses.cookies.flushStore()
    })
  )
}

export function destroyAllViews(): void {
  browserRecoveryPending.clear();wantedBrowserAccounts={}
  for (const id of [...live.keys()]) {
    destroyView(id)
  }
}

