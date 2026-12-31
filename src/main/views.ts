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
import { GameAccountLimit } from '@shared/gameAccountPolicy'
import { checkGameSession, guardGameSession, reserveGameSession } from './gameSessionPolicy'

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
}

const live = new Map<string, LiveView>()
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
  if (!ses || !activity || live.has(id) || activity.downloads || activity.workerSeen) return null
  try {
    if (!ses.isPersistent() || !ses.storagePath || Object.keys(ses.serviceWorkers.getAllRunning()).length) return null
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
let onGameLimit: ((limit: GameAccountLimit) => void) | null = null

function loadFailed(accountId: string, code?: number): void {
  recordDiagnostic('game-load-failed', code)
  onLoadFailure?.(accountId)
}

function loadGame(accountId: string, contents: WebContents, url: string): void {
  reserveGameSession(accountId, contents, url)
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
  const allow = guardGameSession(account.id, contents, error => onGameLimit?.(error))
  configureGameContents(contents, account.name, () => chromeWindow, allow)

  const current=()=>live.get(account.id)?.view.webContents===contents && !contents.isDestroyed()
  contents.on('did-start-navigation', details => { if(details.isMainFrame && current()) onSessionChanged?.(account.id) })
  contents.on('did-navigate', () => emitNav(account.id, contents))
  contents.on('did-navigate-in-page', (_event,_url,isMainFrame) => {
    if(isMainFrame&&current())onSessionChanged?.(account.id,contents.getURL())
    emitNav(account.id, contents)
  })
  contents.on('page-title-updated', () => emitNav(account.id, contents))
  contents.on('did-finish-load', () => {
    const item = live.get(account.id)
    if (!item || item.view.webContents !== contents) return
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
    onSessionChanged?.(account.id)
    setVisible(item, false)
    recordDiagnostic('game-crash', details.exitCode)
    onCrash?.(account.id)
  })
}

function createView(account: Account, initialUrl?: string): LiveView {
  const firstUrl = initialUrl ?? account.url
  checkGameSession(account.id, firstUrl)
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
    attachSessionHandlers(account, view.webContents)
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
    if (isWebUrl(firstUrl)) loadGame(account.id, view.webContents, firstUrl)
    return item
  } catch(error) {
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
  live.delete(accountId)
  onSessionChanged?.(accountId)
  if (item.poppedOut && !item.poppedOut.isDestroyed()) {
    item.poppedOut.contentView.removeChildView(item.view)
    item.poppedOut.destroy()
  }
  if (chromeWindow && !chromeWindow.isDestroyed()) {
    chromeWindow.contentView.removeChildView(item.view)
  }
  if (!item.view.webContents.isDestroyed()) {
    item.view.webContents.close({ waitForBeforeUnload: false })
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
  gameLimit?: (limit: GameAccountLimit) => void
}): void {
  onNavigation = callbacks.navigation ?? null
  onActivity = callbacks.activity ?? null
  onCrash = callbacks.crash ?? null
  onLoadFailure = callbacks.loadFailure ?? null
  onLoadSuccess = callbacks.loadSuccess ?? null
  onSessionChanged = callbacks.sessionChanged ?? null
  onGameLimit = callbacks.gameLimit ?? null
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

export function syncViews(snapshot: WorkspaceSnapshot, initialUrls?: ReadonlyMap<string,string>, launchTarget?: string): { failed?: string; blocked: string[] } {
  let failed: string | undefined
  const blocked: string[] = []
  if (!chromeWindow || chromeWindow.isDestroyed()) {
    return { blocked }
  }
  const wanted = new Set(
    Object.values(snapshot.accounts)
      .filter((account) => account.status === 'running')
      .map((account) => account.id)
  )

  for (const id of live.keys()) {
    if (!wanted.has(id)) {
      destroyView(id)
    }
  }

  for (const account of Object.values(snapshot.accounts)) {
    if (account.status !== 'running') {
      continue
    }
    let item = live.get(account.id)
    if (!item) {
      try {
        item = createView(account,initialUrls?.get(account.id))
        chromeWindow.contentView.addChildView(item.view)
      } catch(error) {
        if(item) {
          live.delete(account.id)
          try { chromeWindow.contentView.removeChildView(item.view) }
          finally { if(!item.view.webContents.isDestroyed()) item.view.webContents.close({waitForBeforeUnload:false}) }
        }
        if (error instanceof GameAccountLimit) {
          blocked.push(account.id)
          onGameLimit?.(error)
          continue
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
  return { failed, blocked }
}

export function restartView(account: Account): void {
  destroyView(account.id)
  if (!chromeWindow || chromeWindow.isDestroyed()) {
    return
  }
  const item = createView(account)
  chromeWindow.contentView.addChildView(item.view)
  if (account.poppedOut) popOut(account)
  if (latestStage) applyStage(latestStage)
}

export function navigate(accountId: string, command: 'back' | 'forward' | 'reload' | 'home' | 'load', url?: string): boolean {
  const item = live.get(accountId)
  if (!item || item.crashed || item.view.webContents.isDestroyed()) {
    return false
  }
  const contents = item.view.webContents
  const history = contents.navigationHistory
  try {
    if (command === 'reload') {
      const current = contents.getURL()
      if (!isWebUrl(current)) return false
      reserveGameSession(accountId, contents, current)
      contents.reload()
    } else if (command === 'back' || command === 'forward') {
      const offset = command === 'back' ? -1 : 1
      if (!history.canGoToOffset(offset)) return false
      const target = history.getEntryAtIndex(history.getActiveIndex() + offset)
      if (!target || !isWebUrl(target.url)) return false
      reserveGameSession(accountId, contents, target.url)
      history.goToOffset(offset)
    } else {
      if (!url || !isWebUrl(url)) return false
      loadGame(accountId, contents, url)
    }
    return true
  } catch (error) {
    if (!(error instanceof GameAccountLimit)) throw error
    onGameLimit?.(error)
    return false
  }
}

export function popOut(account: Account): void {
  const item = live.get(account.id)
  if (!item || item.poppedOut) {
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
  const ses = item?.view.webContents.session ?? session.fromPartition(partitionForAccount(accountId))
  await ses.clearCache()
  await ses.clearStorageData()
  if (item && !item.crashed && !item.view.webContents.isDestroyed()) {
    item.view.webContents.reload()
  }
}

export async function wipeRemovedAccountSession(accountId:string):Promise<void>{
  if(live.has(accountId))throw new Error('Removed account still running')
  const ses=session.fromPartition(partitionForAccount(accountId))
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

export async function flushAll(): Promise<void> {
  const sessions = new Set(
    [...live.values()]
      .filter((item) => !item.view.webContents.isDestroyed())
      .map((item) => item.view.webContents.session)
  )
  await Promise.all(
    [...sessions].map(async (ses) => {
      ses.flushStorageData()
      await ses.cookies.flushStore()
    })
  )
}

export function destroyAllViews(): void {
  for (const id of [...live.keys()]) {
    destroyView(id)
  }
}

