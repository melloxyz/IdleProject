import bundledCatalog from '../../catalog/games.json'
import { createMarketplaceCatalogService, MarketplaceCatalogService } from './marketplace/service'
import {validateMarketplaceInstall} from '@shared/marketplace/request'
import { validateMarketplaceCommand } from '@shared/marketplace/view'
import { CatalogDisk } from './catalog/disk'
import { CatalogEngine } from './catalog/engine'
import { CatalogImages } from './catalog/images'
import { planCatalogLaunch, validateCatalogLaunch } from '@shared/catalog/launch'
import { LaunchReceipts, validLaunchId } from '@shared/catalog/launchReceipts'
import { newId } from '@shared/ids'
import { BrowserWindow, Menu, app, clipboard, dialog, ipcMain, nativeImage, powerMonitor, protocol, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { realpath, writeFile } from 'node:fs/promises'
import { mkdirSync } from 'node:fs'
import { canLaunchAtStartup, portableDataPath } from '@shared/portable'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isTrustedShell, isWebUrl } from '@shared/security'
import { validateAccountId, validateAction, validateCommand, validateNavigation, validateStage } from '@shared/ipcValidation'
import { configureSessionPolicy } from './securityPolicy'
import { recordDiagnostic, flushDiagnostics, openDiagnostics, collectSupportDiagnostics } from './diagnostics'
import { SupportReviewSession } from './supportReview'
import { CacheMaintenance } from './cacheMaintenance'
import { cacheSelection, validCacheToken } from '@shared/cacheMaintenance'
import { cacheText } from '@shared/cacheText'
import { createSecurityPolicyOpener } from './supportSecurityPolicy'
import { saveReviewedSupportFile } from './supportExport'
import { validateSupportReviewRequest,validateSupportExportRequest } from '@shared/supportReview'
import { validatePublicReviewRequest,validatePublicHandoffRequest } from '@shared/supportPublic'
import { supportMetadata } from '@shared/support'
import { t, type MessageKey } from '@shared/i18n'
import { diagnosticDefinition, extensionDiagnostic, marketplaceDiagnostic } from '@shared/diagnosticCodes'
import { RecoveryBudget, isNavigationFailure, type RuntimeIssue, type DiagnosticEvent } from '@shared/resilience'
import iconPath from '../../assets/icon.png?asset'
import type { WindowCommand } from '@shared/ipc'
import type { UpdateCommand } from '@shared/updateStatus'
import type { WorkspaceSnapshot } from '@shared/types'
import { normalizeUrl } from '@shared/urls'
import { accountIdsToWipe, applyAction, emptySnapshot, exportGameList, exportMetadata, gameListImportActions, type WorkspaceAction } from '@shared/workspace'
import { attachAccountLoop, bindAccountLoop } from './accountLoop'
import { verifyIsolation } from './isolationVerify'
import {guardBrowserExtensionVerify,verifyBrowserExtensions} from './browserExtensions/nativeVerify'
import {verifyBrowserExtensionUpdate,type NativeUpdatePhase} from './browserExtensions/nativeUpdateVerify'
import {verifyBrowserExtensionFaults} from './browserExtensions/nativeFaultVerify'
import {verifyBrowserExtensionPerformance} from './browserExtensions/nativePerformanceVerify'
import {verifyBrowserExtensionPrimary} from './browserExtensions/nativePrimaryVerify'
import {parseCommand as parseBrowserCommand,type BrowserCommandResult} from '@shared/browserExtensions/contract'
import {BrowserExtensionCoordinator,type BrowserCoordinatorConfig} from './browserExtensions/coordinator'
import { verifyExtensionRegistry } from './extensions/registryVerify'
import { verifyExtensionIsolation } from './extensions/isolationVerify'
import { verifyCapabilityBroker } from './extensions/brokerVerify'
import { verifyPokeIdleHud } from './extensions/pokeidle/hudVerify'
import { companionEligible,validateCompanionCommand } from '../shared/extensions/companion'
import { EconomyDefaults } from './extensions/pokeidle/economyDefaults'
import type { WebContents } from 'electron'
import { ExtensionCenter } from './extensions/center'
import { validateExtensionCommand } from '../shared/extensions/center'
import { REGISTRY_FILE } from './extensions/registry'
import { CONSENT_FILE,REFRESH_FILE } from './extensions/pokeidle/consentStore'
import { guardUpgradeProfile, verifyUpgrade, isStableUpgradeFixture, type UpgradePhase } from './upgradeVerify'
import { guardCatalogRestart, verifyCatalogRestart, type CatalogRestartPhase } from './catalogRestartVerify'
import { verifyCoreSecurity } from './securityVerify'
import { verifyUi, verifyUpgradeNotice } from './uiVerify'
import { guardCacheVerify, verifyCacheMaintenance, verifyCacheRestart, type CacheVerifyPhase } from './cacheMaintenanceVerify'
import { seedHubFixture } from './hubVerifyFixture'
import { verifyPerformance } from './performanceVerify'
import { collectMetrics, pauseMetrics, resetMetrics } from './metrics'
import { runMetricsTick, shouldSampleMetrics } from '@shared/performance'
import { checkpointSnapshot, completeLegacyProfileTransition, loadSnapshot, saveSnapshot } from './persistence'
import { decodeWorkspace, decodeGameList } from '@shared/workspaceDocument'
import { atomicWrite, readBounded, STORE_FILE, BACKUP_FILE } from '@shared/workspaceStore'
import { verifyPersistence } from './persistenceVerify'
import {
  attachMainWindow,
  beginQuit,
  bindAppSession,
  detachMainWindow,
  focusOrRestoreMainWindow,
  syncDismissedSession
} from './appSession'
import { stopSleepBlock, syncSleepBlock } from './sleepBlock'
import { getUpdateStatus, handleUpdateCommand, startUpdater } from './updater'
import { WhatsNewStore, installedWhatsNew } from './whatsNew'
import {
  applyStage,
  clearAccountSession,
  wipeRemovedAccountSession,
  destroyAllViews,
  flushAll,
  hideEmbeddedViews,
  liveViews,
  ownedIdleCacheSession,
  forgetCacheSession,
  forgetAllCacheSessions,
  navigate,
  restartView,
  retireBrowserExtensionDocument,
  prepareBrowserPreferenceReopen,
  setBrowserExtensionLifecycle,
  setChromeWindow,
  setViewCallbacks,
  stageChromeEditable,
  stageOverlayOpen,
  syncViews
} from './views'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'idleproject-iso',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
  }
])

app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.setName('IdleProject')

const verifying = process.argv.includes('--verify-isolation')
const upgradeArgs = process.argv.filter(arg => arg.startsWith('--verify-upgrade-'))
const upgradePhase: UpgradePhase | undefined = upgradeArgs.length === 1 && upgradeArgs[0] === '--verify-upgrade-seed' ? 'seed' : upgradeArgs.length === 1 && upgradeArgs[0] === '--verify-upgrade-check' ? 'check' : upgradeArgs.length === 1 && upgradeArgs[0] === '--verify-upgrade-reopen' ? 'reopen' : upgradeArgs.length === 1 && upgradeArgs[0] === '--verify-upgrade-rollback' ? 'rollback' : undefined
if (upgradeArgs.length && (!verifying || !upgradePhase || process.env.IDLEPROJECT_VERIFY_RESULT !== '1')) throw new Error('Invalid isolated upgrade invocation')
let upgradeFixture: ReturnType<typeof guardUpgradeProfile> | undefined
const restartArgs=process.argv.filter(arg=>arg.startsWith('--verify-catalog-restart-'))
const restartPhase:CatalogRestartPhase|undefined=restartArgs.length===1 && restartArgs[0]==='--verify-catalog-restart-seed'?'seed':restartArgs.length===1 && restartArgs[0]==='--verify-catalog-restart-check'?'check':undefined
if(restartArgs.length && (!verifying || !restartPhase || upgradePhase || process.env.IDLEPROJECT_VERIFY_RESULT!=='1')) throw Error('Invalid catalog restart invocation')
let restartFixture:ReturnType<typeof guardCatalogRestart>|undefined
const cacheArgs=process.argv.filter(arg=>arg.startsWith('--verify-cache-maintenance-'))
const cachePhase:CacheVerifyPhase|undefined=cacheArgs.length===1&&cacheArgs[0]==='--verify-cache-maintenance-seed'?'seed':cacheArgs.length===1&&cacheArgs[0]==='--verify-cache-maintenance-check'?'check':undefined
if(cacheArgs.length&&(!verifying||!cachePhase||upgradePhase||restartPhase||process.env.IDLEPROJECT_VERIFY_RESULT!=='1'||process.env.IDLEPROJECT_VERIFY_PERFORMANCE==='1'))throw Error('Invalid cache verification invocation')
let cacheNonce:string|undefined
const browserExtensionVerify=process.argv.includes('--verify-browser-extensions')
const browserPrimaryVerify=process.argv.includes('--verify-browser-extensions-primary')
const browserUpdateArgs=process.argv.filter(arg=>arg.startsWith('--verify-browser-extensions-update-'))
const browserUpdatePhase:NativeUpdatePhase|'fault'|'performance'|undefined=browserUpdateArgs.length===1&&browserUpdateArgs[0]==='--verify-browser-extensions-update-seed'?'seed':browserUpdateArgs.length===1&&browserUpdateArgs[0]==='--verify-browser-extensions-update-check'?'check':browserUpdateArgs.length===1&&browserUpdateArgs[0]==='--verify-browser-extensions-update-fault'?'fault':browserUpdateArgs.length===1&&browserUpdateArgs[0]==='--verify-browser-extensions-update-performance'?'performance':undefined
if(browserPrimaryVerify&&(!browserExtensionVerify||browserUpdateArgs.length))throw Error('Invalid browser extension primary fixture invocation')
if(browserUpdateArgs.length&&(!browserExtensionVerify||!browserUpdatePhase))throw Error('Invalid browser extension update fixture invocation')
if(browserExtensionVerify)guardBrowserExtensionVerify(process.env.IDLEPROJECT_VERIFY_PROFILE,verifying&&!upgradePhase&&!restartPhase&&!cachePhase&&process.env.IDLEPROJECT_VERIFY_PERFORMANCE!=='1',browserUpdatePhase,browserPrimaryVerify)
if (verifying && (process.env.IDLEPROJECT_VERIFY_RESULT !== '1' ||
    (!process.env.PORTABLE_EXECUTABLE_DIR && !process.env.IDLEPROJECT_VERIFY_PROFILE))) {
  console.error('Verification requires an isolated test profile; use pnpm verify:isolation')
  app.exit(1)
}

let portable = false
try {
  const portablePath = portableDataPath(process.platform, process.env.PORTABLE_EXECUTABLE_DIR)
  portable = portablePath !== null
  const profile = portablePath ?? (verifying ? process.env.IDLEPROJECT_VERIFY_PROFILE : undefined)
  if (upgradePhase) upgradeFixture = guardUpgradeProfile(profile, portable, upgradePhase)
  if(restartPhase) restartFixture=guardCatalogRestart(profile,portable)
  if(cachePhase)cacheNonce=guardCacheVerify(profile,portable)
  if (profile) {
    mkdirSync(profile, { recursive: true })
    app.setPath('userData', profile)
    app.setPath('sessionData', profile)
  }
} catch (error) {
  dialog.showErrorBox('IdleProject', 'Unable to initialize the portable data directory. Check write permissions.')
  throw error
}
const preloadPath = fileURLToPath(new URL('../preload/index.cjs', import.meta.url))
const gotTheLock = app.requestSingleInstanceLock()

let mainWindow: BrowserWindow | null = null
let whatsNewStore: WhatsNewStore | undefined
const openSecurityPolicy=createSecurityPolicyOpener({
  allowed:()=>!!mainWindow&&!mainWindow.isDestroyed()&&!importing&&!quitPending&&!updatePreparing,
  open:url=>shell.openExternal(url)
})
const supportReview=new SupportReviewSession({
  metadata:()=>supportMetadata({version:app.getVersion(),platform:process.platform,arch:process.arch}),
  diagnostics:collectSupportDiagnostics,
  extensions:()=>extensionCenter?.supportPublicExtensions()??null,
  copy:async text=>{await clipboard.writeText(text);return true},
  open:async url=>{
    if(!mainWindow||mainWindow.isDestroyed()||importing||quitPending||updatePreparing)return false
    await shell.openExternal(url)
    return true
  },
  save:async(text,format,allowed)=>{
    const window=mainWindow
    if(!window||window.isDestroyed())return 'cancelled'
    const active=()=>allowed()&&mainWindow===window&&!window.isDestroyed()&&!importing&&!quitPending&&!updatePreparing
    if(!active())return 'cancelled'
    const extension=format==='json'?'json':'txt'
    const result=await dialog.showSaveDialog(window,{title:t(snapshot.locale,'supportReview'),defaultPath:'idleproject-support-report.'+extension,filters:[{name:extension.toUpperCase(),extensions:[extension]}]})
    if(result.canceled||!result.filePath||!active())return 'cancelled'
    return saveReviewedSupportFile(result.filePath,app.getPath('userData'),text,format,active)
  }
})
const shellFile = new URL('../renderer/index.html', import.meta.url).href
const shellUrl = !app.isPackaged && process.env.ELECTRON_RENDERER_URL ? process.env.ELECTRON_RENDERER_URL : shellFile

function trustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  try {
    const contents = mainWindow?.webContents
    const frame = event.senderFrame
    return Boolean(contents && !contents.isDestroyed() && frame &&
      isTrustedShell(frame.url, shellUrl, frame === contents.mainFrame, event.sender === contents))
  } catch {
    return false
  }
}

function trustedHandle(channel: string, handler: (...args: unknown[]) => unknown, count = 0): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!trustedSender(event) || args.length !== count) { recordDiagnostic('ipc-rejected'); throw new Error('IPC request rejected') }
    if ((importing || quitPending) && !['idleproject:getState', 'idleproject:version', 'idleproject:platform', 'idleproject:portable', 'idleproject:getUpdateStatus'].includes(channel)) throw new Error('Workspace is busy')
    return handler(...args)
  })
}

function rejectPayload(): never { recordDiagnostic('ipc-rejected'); throw new Error('Invalid IPC payload') }
let snapshot: WorkspaceSnapshot = emptySnapshot()
function showDiagnostic(key:MessageKey,event:DiagnosticEvent):void {
  dialog.showErrorBox('IdleProject',t(snapshot.locale,key)+' ('+diagnosticDefinition(event)?.id+')')
}
let extensionCenter: ExtensionCenter | undefined
// A reviewed production channel/key/root must be separately owner-approved.
// Deliberately no environment, renderer, workspace or Mods-derived configuration.
const browserExtensionConfiguration:BrowserCoordinatorConfig|null=null
let browserCoordinator:BrowserExtensionCoordinator|null=null
let marketplace:MarketplaceCatalogService|undefined
let marketplaceTrustState:string|null=null
let saveTimer: NodeJS.Timeout | null = null
let workspaceReady = false
let importing = false
const pendingRemovals=new Set<Promise<void>>()
let quitAfterImport = false
let quitPending = false
let quitFlushed = false
let updatePreparing = false
let saveWarningShown = false
const launchReceipts = new LaunchReceipts()
const recoveryBudget = new RecoveryBudget()
const shellBudget = new RecoveryBudget()
const gameTimers = new Map<string, ReturnType<typeof setTimeout>>()
const trackedRecovery = new Set<string>()
const awaitingRecovery = new Set<string>()
class CacheBusyError extends Error {}
const pendingSessionClears = new Map<string,Promise<void>>()
const describeCacheAccount = (id: string) => {
  const account = snapshot.accounts[id]
  const game = snapshot.tabs.find(tab => tab.id === account?.tabId)
  return { id, name: account?.name ?? id, game: game?.name ?? '', status: account?.status === 'running' ? 'active' as const : pendingSessionClears.has(id) ? 'busy' as const : 'unavailable' as const }
}
const cacheMaintenance = new CacheMaintenance({
  allowed: () => workspaceReady && !!mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isCrashed() &&
    !importing && !quitPending && !updatePreparing && pendingRemovals.size === 0,
  describe: describeCacheAccount,
  resolve: id => {
    if (!validateAccountId(id, snapshot)) return null
    const account = snapshot.accounts[id]
    if (account.status !== 'closed' || pendingSessionClears.has(id) || gameTimers.has(id)) return null
    const tab = snapshot.tabs.find(tab => tab.id === account.tabId && tab.accountOrder.includes(id))
    const ses = tab && ownedIdleCacheSession(id)
    return ses && tab ? { id, name: account.name, game: tab.name, identity: account, session: ses } : null
  },
  confirm: async rows => {
    const window = mainWindow
    if (!window || window.isDestroyed()) return false
    const locale = snapshot.locale
    const tr = (key: Parameters<typeof cacheText>[1]) => cacheText(locale,key)
    const size = new Intl.NumberFormat(locale==='pt'?'pt-BR':locale, {maximumFractionDigits:2})
    const detail = rows.map(row => JSON.stringify(row.name)+' / '+JSON.stringify(row.game)+' : '+size.format((row.bytes ?? 0)/1024**2)+' MiB').join('\n')
    const response = await dialog.showMessageBox(window, {type:'warning',title:tr('title'),message:tr('dialogTitle'),
      detail: tr('dialogDetail')+'\n\n'+detail,buttons:[tr('cancel'),tr('confirm')],defaultId:0,cancelId:0,noLink:true})
    return response.response === 1 && mainWindow === window && !window.isDestroyed()
  },
  progress: (completed,total) => {
    const contents=mainWindow?.webContents
    if(contents&&!contents.isDestroyed()&&!contents.isCrashed()) contents.send('idleproject:cacheProgress',{completed,total})
  }
})
function validatedCacheIds(input: unknown): string[] {
  const ids = cacheSelection(input)
  if (!ids || !ids.every(id => validateAccountId(id, snapshot))) return rejectPayload()
  return ids
}

function sendIssue(issue: RuntimeIssue): void {
  const contents = mainWindow?.webContents
  if (contents && !contents.isDestroyed() && !contents.isCrashed()) {
    try { contents.send('idleproject:runtimeIssue', issue) } catch { /* shell may be closing */ }
  }
}

function pruneRecovery(): void {
  for (const id of trackedRecovery) {
    if (snapshot.accounts[id]?.status === 'running') continue
    const timer = gameTimers.get(id)
    if (timer) clearTimeout(timer)
    gameTimers.delete(id)
    recoveryBudget.reset(id)
    trackedRecovery.delete(id)
    awaitingRecovery.delete(id)
  }
}
function cancelRecovery(): void {
  for (const timer of gameTimers.values()) clearTimeout(timer)
  gameTimers.clear()
}

function recoverGame(id: string): void {
  if (quitPending || gameTimers.has(id) || snapshot.accounts[id]?.status !== 'running') return
  if (importing) {
    gameTimers.set(id, setTimeout(() => { gameTimers.delete(id); recoverGame(id) }, 250))
    trackedRecovery.add(id)
    return
  }
  trackedRecovery.add(id)
  const delay = recoveryBudget.failure(id)
  if (delay === null) {
    recordDiagnostic('game-retry-exhausted')
    commit({ type: 'account/setStatus', id, status: 'closed' })
    sendIssue('game-retry-exhausted')
    return
  }
  const failed = liveViews().get(id)
  recordDiagnostic('game-retry', delay)
  sendIssue('game-retry')
  awaitingRecovery.add(id)
  const retry = () => {
    gameTimers.delete(id)
    const account = snapshot.accounts[id]
    if (quitPending || account?.status !== 'running' || liveViews().get(id) !== failed) return
    if (importing) { gameTimers.set(id, setTimeout(retry, 250)); return }
    try { restartView(account) } catch {
      recordDiagnostic('game-retry-exhausted')
      commit({ type: 'account/setStatus', id, status: 'closed' })
      sendIssue('game-retry-exhausted')
    }
  }
  gameTimers.set(id, setTimeout(retry, delay))
}

function installViewCallbacks(): void {
  const lastTouch = new Map<string, number>()
  const economy=new EconomyDefaults()
  const economyContents=new Map<string,WebContents>()
  setViewCallbacks({
    sessionChanged: (id,url) => {
      extensionCenter?.sessionChanged(id,url)
      const prior=economyContents.get(id)
      const game=liveViews().get(id)?.view.webContents
      if(prior&&(!url||prior!==game)){economy.cancel(prior);economyContents.delete(id)}
      const eligible=()=>!quitPending&&!importing&&!updatePreparing&&snapshot.accounts[id]?.status==='running'&&companionEligible(snapshot.accounts[id].homeUrl)&&liveViews().get(id)?.view.webContents===game
      if(url&&game&&eligible()){economyContents.set(id,game);economy.start(game,eligible)}
      const contents=mainWindow?.webContents
      if(contents&&!contents.isDestroyed()&&!contents.isCrashed()) {try{contents.send('idleproject:extensionChanged')}catch{/* Shell closing. */}}
    },
    navigation: nav => {
      const contents = mainWindow?.webContents
      if (contents && !contents.isDestroyed() && !contents.isCrashed()) contents.send('idleproject:navigation', nav)
    },
    activity: (accountId, at) => {
      const previous = lastTouch.get(accountId) ?? 0
      if (at - previous < 4000) return
      lastTouch.set(accountId, at)
      commit({ type: 'account/touch', id: accountId, at })
    },
    crash: recoverGame,
    loadFailure: () => sendIssue('game-load-failed'),
    loadSuccess: id => {
      if (awaitingRecovery.delete(id)) { recordDiagnostic('game-recovered'); sendIssue('game-recovered') }
    }
  })
}

function cancelSaveTimer(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
}

function reportSaveFailure(): void {
  recordDiagnostic('workspace-save-failed')
  if (!saveWarningShown && !verifying && !quitPending) {
    saveWarningShown = true
    showDiagnostic('runtimeWorkspaceSaveFailed','workspace-save-failed')
  }
}

async function persistCurrent(): Promise<void> {
  cancelSaveTimer()
  await saveSnapshot(snapshot)
  saveWarningShown = false
}

function scheduleSave(): void {
  if (!workspaceReady || quitPending || importing) return
  cancelSaveTimer()
  saveTimer = setTimeout(() => {
    saveTimer = null
    saveSnapshot(snapshot).then(() => { saveWarningShown = false }, reportSaveFailure)
  }, 250)
}

function broadcast(): void {
  const contents = mainWindow?.webContents
  if (contents && !contents.isDestroyed() && !contents.isCrashed()) {
    try { contents.send('idleproject:state', snapshot) } catch { /* shell may be closing */ }
  }
}

function applyDispatchEffects(action: WorkspaceAction, before: WorkspaceSnapshot): void {
  if(before.activeTabId!==snapshot.activeTabId)extensionCenter?.invalidateLivePanel()
  if (action.type === 'prefs/launchAtStartup') {
    app.setLoginItemSettings({ openAtLogin: action.value })
  }
  if (before.accounts !== snapshot.accounts && action.type !== 'account/touch') for (const id of Object.keys(before.accounts)) {
    if (!Object.hasOwn(snapshot.accounts,id)) forgetCacheSession(id)
    if (Object.hasOwn(snapshot.accounts,id) && before.accounts[id].homeUrl !== snapshot.accounts[id].homeUrl) void extensionCenter?.revokeAccount(id).catch(()=>{recordDiagnostic('session-clear-failed');sendIssue('session-clear-failed')})
  }
  if(browserCoordinator&&action.type!=='account/touch'&&(before.accounts!==snapshot.accounts||before.tabs!==snapshot.tabs)){
    // Home or tab-origin changes revoke persisted grants before syncViews can
    // consume the new identity. Deletion cleanup is awaited by dispatch.
    for(const [id,prior] of Object.entries(before.accounts)){
      const next=snapshot.accounts[id]
      if(!next)continue
      const oldBase=before.tabs.find(tab=>tab.id===prior.tabId)?.baseUrl,newBase=snapshot.tabs.find(tab=>tab.id===next.tabId)?.baseUrl
      if(prior.homeUrl!==next.homeUrl||prior.tabId!==next.tabId||oldBase!==newBase)void browserCoordinator.revokeAccount(id).catch(()=>{recordDiagnostic('session-clear-failed');sendIssue('session-clear-failed')})
    }
    browserCoordinator.revalidate()
  }
  // Destructive renderer actions await cleanup after native view disposal in dispatch.
}

function afterSnapshotWrite(initialUrls?: ReadonlyMap<string,string>, launchTarget?: string): void {
  pruneRecovery()
  const failed = syncViews(snapshot,initialUrls,launchTarget)
  if (failed) {
    // Preserve the account and its partition, but make its closed state explicit.
    snapshot=applyAction(snapshot,{type:'account/setStatus',id:failed,status:'closed'})
    recordDiagnostic('game-load-failed')
    sendIssue('game-load-failed')
  }
  syncSleepBlock(snapshot)
  syncDismissedSession(snapshot)
  broadcast()
  scheduleSave()
}

function commitAll(actions: WorkspaceAction[], initialUrls?: ReadonlyMap<string,string>, launchTarget?: string): WorkspaceSnapshot {
  if (actions.length === 0 || importing || quitPending) {
    return snapshot
  }
  const reserved = cacheMaintenance.reservedId()
  if (reserved) {
    let proposed = snapshot
    for (const action of actions) {
      if (action.type === 'prefs/launchAtStartup' && !canLaunchAtStartup(portable)) continue
      proposed = applyAction(proposed,action)
    }
    const account = snapshot.accounts[reserved]
    const beforeTab = snapshot.tabs.find(tab => tab.id === account?.tabId)
    const afterTab = proposed.tabs.find(tab => tab.id === account?.tabId)
    if (proposed.accounts[reserved] !== account || beforeTab?.name !== afterTab?.name) throw new CacheBusyError('Account cache maintenance is busy')
  }
  const initial = snapshot
  let needsNativeSync = false
  for (const action of actions) {
    if (action.type === 'prefs/launchAtStartup' && !canLaunchAtStartup(portable)) continue
    const before = snapshot
    snapshot = applyAction(snapshot, action)
    if (snapshot === before) continue
    applyDispatchEffects(action, before)
    if (action.type !== 'account/touch' && action.type !== 'window/bounds') needsNativeSync = true
  }
  if (snapshot === initial) return snapshot
  if (needsNativeSync) afterSnapshotWrite(initialUrls,launchTarget)
  else { broadcast(); scheduleSave() }
  return snapshot
}

function commit(action: WorkspaceAction): WorkspaceSnapshot {
  return commitAll([action])
}

function createWindow(reveal = true): void {
  resetMetrics()
  const bounds = snapshot.windowBounds
  mainWindow = new BrowserWindow({
    width: bounds?.width ?? 1440,
    height: bounds?.height ?? 900,
    x: bounds?.x,
    y: bounds?.y,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    frame: false,
    title: 'IdleProject',
    icon: iconPath,
    backgroundColor: snapshot.theme === 'light' ? '#ffffff' : '#141414',
    titleBarStyle: process.platform === 'darwin' ? 'hidden' : undefined,
    trafficLightPosition: { x: 14, y: 10 },
    webPreferences: {
      preload: preloadPath,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      backgroundThrottling: false
    }
  })

  setChromeWindow(mainWindow)
  attachMainWindow(mainWindow)
  Menu.setApplicationMenu(null)
  attachAccountLoop(mainWindow.webContents, 'chrome')

  // Chromium visibility can stay "visible" when throttling is disabled.
  // Send one lifecycle invalidation, not a metric sample, on native suspension.
  const metricsWindow=mainWindow
  let metricsPauseNotified=false
  const suspendShellMetrics=()=>{
    pauseMetrics()
    if(metricsPauseNotified||metricsWindow.isDestroyed()||metricsWindow.webContents.isDestroyed()||metricsWindow.webContents.isCrashed())return
    metricsPauseNotified=true
    try {metricsWindow.webContents.send('idleproject:metrics',null)}catch{recordDiagnostic('metrics-failed')}
  }
  const resumeShellMetrics=()=>{
    if(metricsWindow.isVisible()&&!metricsWindow.isMinimized())metricsPauseNotified=false
  }
  mainWindow.on('hide',suspendShellMetrics)
  mainWindow.on('minimize',suspendShellMetrics)
  mainWindow.on('show',resumeShellMetrics)
  mainWindow.on('restore',resumeShellMetrics)
  mainWindow.on('ready-to-show', () => { if (reveal) mainWindow?.show() })
  mainWindow.on('resized', persistBounds)
  mainWindow.on('moved', persistBounds)
  mainWindow.on('closed', () => {
    resetMetrics()
    cancelRecovery()
    detachMainWindow()
    setChromeWindow(null)
    mainWindow = null
  })

  const contents = mainWindow.webContents
  contents.on('did-start-navigation', details => {if(details.isMainFrame)extensionCenter?.cancelPending()})
  configureSessionPolicy(contents.session, false)
  contents.on('will-frame-navigate', (event) => {
    if (!isTrustedShell(event.url, shellUrl, event.isMainFrame, true)) event.preventDefault()
  })
  contents.on('will-redirect', (event) => {
    if (!isTrustedShell(event.url, shellUrl, event.isMainFrame, true)) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.setWindowOpenHandler((details) => {
    if (isWebUrl(details.url)) shell.openExternal(details.url).catch(() => recordDiagnostic('external-open-failed'))
    return { action: 'deny' }
  })

  let shellTimer: ReturnType<typeof setTimeout> | undefined
  const recoverShell = () => {
    pauseMetrics()
    if (shellTimer || quitPending || contents.isDestroyed()) return
    hideEmbeddedViews()
    const delay = shellBudget.failure('shell')
    if (delay === null) {
      recordDiagnostic('shell-retry-exhausted')
      if (!verifying) showDiagnostic('runtimeShellStopped','shell-retry-exhausted')
      beginQuit()
      return
    }
    recordDiagnostic('shell-retry', delay)
    shellTimer = setTimeout(() => {
      shellTimer = undefined
      if (!quitPending && !contents.isDestroyed()) loadShell()
    }, delay)
  }
  const loadShell = () => {
    void contents.loadURL(shellUrl).catch((error: unknown) => {
      if (contents.isDestroyed()) return
      const code = (error as { errno?: number })?.errno
      if (code === -3) return
      recordDiagnostic('shell-load-failed', code)
      recoverShell()
    })
  }
  contents.on('did-fail-load', (_event, code, _description, _url, mainFrame) => {
    if (isNavigationFailure(code, mainFrame)) {
      recordDiagnostic('shell-load-failed', code)
      recoverShell()
    }
  })
  contents.on('did-start-navigation',details=>{if(details.isMainFrame){supportReview.invalidate();cacheMaintenance.cancel()}})
  contents.on('render-process-gone', (_event, details) => {
    supportReview.invalidate()
    cacheMaintenance.cancel()
    extensionCenter?.cancelPending()
    recordDiagnostic('shell-crash', details.exitCode)
    recoverShell()
  })
  contents.on('destroyed', () => { supportReview.invalidate(); cacheMaintenance.cancel(); extensionCenter?.cancelPending(); if (shellTimer) clearTimeout(shellTimer) })
  loadShell()
}

function persistBounds(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }
  const bounds = mainWindow.getBounds()
  commit({ type: 'window/bounds', bounds })
}

const JSON_FILE_FILTER = [{ name: 'JSON', extensions: ['json'] }]

async function protectWorkspaceFiles(file: string): Promise<void> {
  const profile = await realpath(app.getPath('userData'))
  const parent = await realpath(dirname(file))
  const compare = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value
  if (compare(profile) !== compare(parent)) return
  const name = basename(file).toLowerCase()
  if ([STORE_FILE, BACKUP_FILE, 'workspace.retired-accounts.json', 'extensions.revocations.json', REGISTRY_FILE, CONSENT_FILE, REFRESH_FILE, 'workspace.enc', 'workspace.json'].includes(name) ||
      name.startsWith('workspace.pre-import-') || name.startsWith('workspace.corrupt-')) {
    throw new Error('Reserved internal workspace path')
  }
}

async function chooseJsonSavePath(title: string, defaultPath: string): Promise<string | null> {
  if (!mainWindow) {
    return null
  }
  const result = await dialog.showSaveDialog(mainWindow, {
    title,
    defaultPath,
    filters: JSON_FILE_FILTER
  })
  if (result.canceled || !result.filePath) {
    return null
  }
  return result.filePath
}

async function chooseJsonOpenPath(title: string): Promise<string | null> {
  if (!mainWindow) {
    return null
  }
  const result = await dialog.showOpenDialog(mainWindow, {
    title,
    filters: JSON_FILE_FILTER,
    properties: ['openFile']
  })
  const file = result.filePaths[0]
  if (result.canceled || !file) {
    return null
  }
  return file
}

function registerIpc(): void {
  const catalogDisk = new CatalogDisk(join(app.getPath('userData'), verifying ? 'games-catalog-verify' : 'games-catalog'))
  const catalogEngine = new CatalogEngine(JSON.stringify(bundledCatalog), catalogDisk, undefined, Date.now, !verifying)
  const catalogImages = new CatalogImages(catalogEngine, catalogDisk, app.getAppPath(), undefined, Date.now, !verifying)
  const catalogService=marketplace
  if(!catalogService)throw Error('Marketplace service unavailable')
  let lastDiagnosticStatus: string | undefined
  const notifyTrust=async(force:boolean|null)=>{
    const view=force===null?await catalogService.inspect():await catalogService.refresh(force)
    if(view.status!==lastDiagnosticStatus){
      lastDiagnosticStatus=view.status
      const diagnostic=marketplaceDiagnostic(view.status)
      if(diagnostic)recordDiagnostic(diagnostic)
    }
    const key=JSON.stringify([view.status,view.catalogDigest,view.revokedDigests])
    if(marketplaceTrustState!==null&&marketplaceTrustState!==key){
      extensionCenter?.invalidateLivePanel()
      const contents=mainWindow?.webContents
      if(contents&&!contents.isDestroyed()&&!contents.isCrashed()){try{contents.send('idleproject:extensionChanged')}catch{/* Shell closing */}}
    }
    marketplaceTrustState=key
    return view
  }
  if(!verifying&&catalogService.configured){
    void notifyTrust(false).catch(()=>recordDiagnostic('marketplace-unavailable'))
    const timer=setInterval(()=>{if(!quitPending&&!importing)void notifyTrust(false).catch(()=>recordDiagnostic('marketplace-unavailable'))},6*3600*1000)
    timer.unref()
    const expiryTimer=setInterval(()=>{if(!quitPending&&!importing)void notifyTrust(null).catch(()=>recordDiagnostic('marketplace-unavailable'))},60*1000)
    expiryTimer.unref()
  }
  trustedHandle('idleproject:marketplaceInstall',async request=>{
    if(!validateMarketplaceInstall(request))return rejectPayload()
    const window=mainWindow
    if(!extensionCenter||!window||window.isDestroyed()){recordDiagnostic('marketplace-install-failed');return {status:'unavailable',entries:[]}}
    const result=await extensionCenter.marketplaceInstall(request,catalogService,app.getVersion(),window,()=>mainWindow===window&&!importing&&!quitPending&&!updatePreparing).catch(error=>{recordDiagnostic('marketplace-install-failed');throw error})
    const diagnostic=extensionDiagnostic(result.status,true)
    if(diagnostic)recordDiagnostic(diagnostic)
    if(!window.isDestroyed()&&!window.webContents.isCrashed())window.webContents.send('idleproject:extensionChanged')
    return result
  },1)
  trustedHandle('idleproject:marketplaceCommand', command => {
    if(!validateMarketplaceCommand(command))return rejectPayload()
    return notifyTrust(command.kind==='inspect'?null:command.kind==='refresh').catch(error=>{recordDiagnostic('marketplace-unavailable');throw error})
  },1)
  const observeHub=async(result:ReturnType<typeof catalogEngine.snapshot>)=>{
    const view=await result.catch(error=>{recordDiagnostic('hub-catalog-failed');throw error})
    if(view.state==='error'&&view.error!=='offline')recordDiagnostic('hub-catalog-failed')
    return view
  }
  trustedHandle('idleproject:catalogSnapshot', () => observeHub(catalogEngine.snapshot()))
  trustedHandle('idleproject:catalogRefresh', mode => {
    if (mode !== 'manual' && mode !== 'stale') rejectPayload()
    return observeHub(catalogEngine.refresh(mode === 'manual'))
  }, 1)
  trustedHandle('idleproject:catalogImage', id => {
    if (typeof id !== 'string' || id.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) rejectPayload()
    return catalogImages.get(id as string)
  }, 1)
  trustedHandle('idleproject:catalogLaunch', async (request,confirmation) => {
    if (!validateCatalogLaunch(request) || !validLaunchId(confirmation)) rejectPayload()
    const catalog=(await catalogEngine.snapshot()).catalog
    if (importing || quitPending || updatePreparing || !workspaceReady || !mainWindow || mainWindow.isDestroyed()) throw new Error('Workspace is busy')
    launchReceipts.run(confirmation,request,()=>{
      const plan=planCatalogLaunch(snapshot,catalog,request,{tabId:newId(),accountId:newId()})
      if (!plan) rejectPayload()
      const start=plan.actions.find(action=>action.type==='account/setStatus' && action.status==='running')
      const target=start?.type==='account/setStatus'?start.id:undefined
      // Commit once; only a newly created native view receives the initial referral.
      commitAll(plan.actions,plan.accountId===null?undefined:new Map([[plan.accountId,plan.initialUrl]]),target)
    })
    return snapshot
  },2)
  trustedHandle('idleproject:companionCommand', command => {
    if(!validateCompanionCommand(command))return rejectPayload()
    const window=mainWindow
    const controller=extensionCenter?.companionController(verifying)
    if(!window||window.isDestroyed()||!controller)return {status:'preview',authorized:false,hud:null}
    return controller.command(command,window,()=>mainWindow===window&&extensionCenter?.companionController(verifying)===controller&&!importing&&!quitPending&&!updatePreparing)
  },1)
  trustedHandle('idleproject:extensionCommand', async command => {
    const window = mainWindow
    if(!validateExtensionCommand(command))return rejectPayload()
    if (!extensionCenter || !window || window.isDestroyed()){recordDiagnostic('extension-unavailable');return {status:'unavailable',entries:[]}}
    const result=await extensionCenter.command(command, window, () => mainWindow === window && !importing && !quitPending && !updatePreparing).catch(error=>{recordDiagnostic('extension-failed');throw error})
    const diagnostic=extensionDiagnostic(result.status)
    if(diagnostic)recordDiagnostic(diagnostic)
    if(validateExtensionCommand(command)&&command.kind!=='list'&&!window.isDestroyed()&&!window.webContents.isCrashed())window.webContents.send('idleproject:extensionChanged')
    return result
  },1)
  // Independent trusted shell channel. Production remains unconfigured.
  trustedHandle('idleproject:browserExtensionCommand', async(command):Promise<BrowserCommandResult> => {
    let parsed:ReturnType<typeof parseBrowserCommand>
    try{parsed=parseBrowserCommand(command)}catch{return rejectPayload()}
    if(!browserCoordinator)return {status:'unconfigured',entries:[]}
    if(!workspaceReady||importing||quitPending||updatePreparing||pendingRemovals.size||pendingSessionClears.size||cacheMaintenance.busy)throw Error('Workspace is busy')
    return browserCoordinator.command(parsed)
  },1)
  trustedHandle('idleproject:getState', () => snapshot)
  trustedHandle('idleproject:openDiagnostics', () => openDiagnostics())
  trustedHandle('idleproject:reportRuntimeIssue', (issue) => {
    if (issue !== 'renderer-boundary' && issue !== 'renderer-operation') rejectPayload()
    recordDiagnostic(issue)
    if (issue === 'renderer-boundary') hideEmbeddedViews()
    else sendIssue('renderer-operation')
  }, 1)
  trustedHandle('idleproject:dispatch', async (action) => {
    if (!validateAction(action, snapshot)) rejectPayload()
    if(action.type!=='tab/delete'&&action.type!=='account/delete')return commit(action)
    if(importing||quitPending||updatePreparing||pendingSessionClears.size)throw new Error('Workspace is busy')
    const ids=accountIdsToWipe(snapshot,action)
    commit(action)
    // Commit destroys the removed views before clearing their isolated partitions.
    // Await both storage and consent cleanup rather than acknowledge prematurely.
    const saved=persistCurrent().catch(error=>{reportSaveFailure();throw error})
    const cleared=Promise.allSettled(ids.map(async id=>{
      const wipe=async()=>{
        await browserCoordinator?.revokeAccount(id)
        await browserCoordinator?.waitForRelease(id)
        await wipeRemovedAccountSession(id)
      }
      const results=await Promise.allSettled([extensionCenter?.revokeAccount(id),wipe()])
      if(results.some(r=>r.status==='rejected'))throw new Error('Session cleanup failed')
    })).then(results=>{
      if(results.some(r=>r.status==='rejected')){recordDiagnostic('session-clear-failed');sendIssue('session-clear-failed');throw new Error('Session cleanup failed')}
    })
    const removal=Promise.allSettled([saved,cleared]).then(results=>{
      if(results.some(r=>r.status==='rejected'))throw new Error('Removal cleanup incomplete')
    })
    pendingRemovals.add(removal)
    try{await removal;return snapshot}
    finally{pendingRemovals.delete(removal)}
  }, 1)
  trustedHandle('idleproject:navigate', (command) => {
    if (!validateNavigation(command, snapshot)) rejectPayload()
    if (command.kind === 'reload-tab') {
      const ids = Object.values(snapshot.accounts)
        .filter((account) => account.tabId === command.tabId && account.status === 'running')
        .map((account) => account.id)
      for (const id of ids) {
        navigate(id, 'reload')
      }
      return
    }
    if (command.kind === 'load') {
      const url = normalizeUrl(command.url)
      commit({ type: 'account/setUrl', id: command.accountId, url })
      navigate(command.accountId, 'load', url)
      return
    }
    if (command.kind === 'home') {
      const account = snapshot.accounts[command.accountId]
      if (account) {
        navigate(command.accountId, 'home', account.homeUrl)
      }
      return
    }
    navigate(command.accountId, command.kind)
  }, 1)
  trustedHandle('idleproject:cacheInspect', input => cacheMaintenance.inspect(validatedCacheIds(input)), 1)
  trustedHandle('idleproject:cachePrepare', input => cacheMaintenance.prepare(validatedCacheIds(input)), 1)
  trustedHandle('idleproject:cacheExecute', input => {
    if (!validCacheToken(input)) rejectPayload()
    return cacheMaintenance.execute(input)
  }, 1)
  trustedHandle('idleproject:cacheCancel', () => cacheMaintenance.cancel())
  trustedHandle('idleproject:clearSession', async (accountId) => {
    if (!validateAccountId(accountId, snapshot)) rejectPayload()
    if (cacheMaintenance.reserved(accountId) || pendingSessionClears.has(accountId) || pendingRemovals.size) throw new Error('Account session is busy')
    cacheMaintenance.invalidateAccount(accountId)
    // Register before performing any async revocation or native storage work.
    // Shutdown can then await the exact transaction without racing its cleanup.
    const clearing=Promise.resolve().then(async()=>{
      try { await browserCoordinator?.revokeAccount(accountId); await browserCoordinator?.waitForRelease(accountId); await extensionCenter?.revokeAccount(accountId); await clearAccountSession(accountId) }
      catch { recordDiagnostic('session-clear-failed'); sendIssue('session-clear-failed'); throw new Error('Session clear failed') }
    })
    pendingSessionClears.set(accountId,clearing)
    try{await clearing}finally{pendingSessionClears.delete(accountId)}
  }, 1)
  ipcMain.on('idleproject:reportStage', (event, ...args: unknown[]) => {
    if (trustedSender(event) && args.length === 1 && validateStage(args[0])) applyStage(args[0])
  })
  trustedHandle('idleproject:window', (value) => {
    if (!validateCommand('window', value)) rejectPayload()
    const command = value as WindowCommand
    if (command === 'quit') {
      beginQuit()
      return false
    }
    if (!mainWindow) {
      return false
    }
    if (command === 'min') {
      mainWindow.minimize()
    }
    if (command === 'max') {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize()
      } else {
        mainWindow.maximize()
      }
    }
    if (command === 'close') {
      mainWindow.close()
    }
    return mainWindow.isMaximized()
  }, 1)
  trustedHandle('idleproject:export', async () => {
    const filePath = await chooseJsonSavePath('Export workspace', 'idleproject-workspace.json')
    if (!filePath) {
      return false
    }
    try {
      await protectWorkspaceFiles(filePath)
      await atomicWrite(filePath, JSON.stringify(exportMetadata(snapshot), null, 2))
      return true
    } catch {
      recordDiagnostic('workspace-export-failed')
      showDiagnostic('runtimeWorkspaceExportFailed','workspace-export-failed')
      return false
    }
  })
  trustedHandle('idleproject:import', async () => {
    const file = await chooseJsonOpenPath('Import workspace')
    if (!file) {
      return false
    }
    try {
      const next = decodeWorkspace(JSON.parse((await readBounded(file)).toString('utf8').replace(/^\uFEFF/, '')), 'import')
      const response = await dialog.showMessageBox(mainWindow!, {
        type: 'warning', title: 'IdleProject', message: 'Replace the current workspace?',
        detail: 'A backup of the current workspace will be saved. Imported accounts start closed. Existing browser session data is not deleted.',
        buttons: ['Cancel', 'Import'], defaultId: 0, cancelId: 0
      })
      if (response.response !== 1 || importing || quitPending || pendingRemovals.size || pendingSessionClears.size || cacheMaintenance.busy) return false
      cacheMaintenance.cancel()
      supportReview.invalidate()
      importing = true
      try {
        await browserCoordinator?.revokeAll()
        await browserCoordinator?.waitForRelease()
        await extensionCenter?.revokeAll()
        cancelSaveTimer()
        // Retain local machine preferences; an imported document cannot change OS startup settings.
        const replacement = { ...next, launchAtStartup: snapshot.launchAtStartup, windowBounds: snapshot.windowBounds, blockSleepWhileRunning: snapshot.blockSleepWhileRunning }
        await saveSnapshot(snapshot)
        await checkpointSnapshot(snapshot)
        await saveSnapshot(replacement)
        forgetAllCacheSessions()
        snapshot = replacement
        // Disk commit succeeded; do not report an import failure if view refresh fails.
        try { afterSnapshotWrite() } catch { recordDiagnostic('workspace-view-refresh-failed'); showDiagnostic('runtimeWorkspaceRefreshFailed','workspace-view-refresh-failed') }
        return true
      } finally {
        importing = false
        if (quitAfterImport) { quitAfterImport = false; app.quit() }
      }
    } catch {
      recordDiagnostic('workspace-import-failed')
      showDiagnostic('runtimeWorkspaceImportFailed','workspace-import-failed')
      return false
    }
  })
  trustedHandle('idleproject:exportGames', async () => {
    try {
      const filePath = await chooseJsonSavePath('Export game list', 'idleproject-games.json')
      if (!filePath) {
        return false
      }
      await protectWorkspaceFiles(filePath)
      await atomicWrite(filePath, JSON.stringify(exportGameList(snapshot)))
      return true
    } catch {
      recordDiagnostic('workspace-export-failed')
      showDiagnostic('runtimeWorkspaceExportFailed','workspace-export-failed')
      return false
    }
  })
  trustedHandle('idleproject:importGames', async () => {
    try {
      const file = await chooseJsonOpenPath('Import game list')
      if (!file) {
        return false
      }
      const tabs = decodeGameList(JSON.parse((await readBounded(file)).toString('utf8').replace(/^\uFEFF/, '')))
      if (tabs.length === 0) {
        return false
      }
      if (snapshot.tabs.length + tabs.length > 4096 || importing || quitPending) return false
      commitAll(gameListImportActions(snapshot, tabs))
      return true
    } catch {
      recordDiagnostic('workspace-import-failed')
      showDiagnostic('runtimeGameListImportFailed','workspace-import-failed')
      return false
    }
  })
  trustedHandle('idleproject:version', () => app.getVersion())
  trustedHandle('idleproject:platform', () => process.platform)
  trustedHandle('idleproject:supportMetadata', () => supportMetadata({version:app.getVersion(),platform:process.platform,arch:process.arch}))
  trustedHandle('idleproject:prepareSupportReport',request=>{
    if(!validateSupportReviewRequest(request))rejectPayload()
    if(updatePreparing)return null
    return supportReview.prepare(request)
  },1)
  trustedHandle('idleproject:exportSupportReport',request=>{
    if(!validateSupportExportRequest(request))rejectPayload()
    if(updatePreparing)return 'busy'
    return supportReview.export(request)
  },1)
  trustedHandle('idleproject:preparePublicSupportReport',request=>{
    if(!validatePublicReviewRequest(request))rejectPayload()
    if(updatePreparing)return null
    return supportReview.preparePublic(request)
  },1)
  trustedHandle('idleproject:handoffPublicSupportReport',request=>{
    if(!validatePublicHandoffRequest(request))rejectPayload()
    if(updatePreparing)return 'busy'
    return supportReview.handoff(request)
  },1)
  trustedHandle('idleproject:retryPublicSupportReport',request=>{
    if(!validatePublicHandoffRequest(request))rejectPayload()
    if(updatePreparing)return 'busy'
    return supportReview.retryPublic(request)
  },1)
  trustedHandle('idleproject:openSecurityPolicy',openSecurityPolicy)
  trustedHandle('idleproject:invalidateSupportReport',()=>supportReview.invalidate())
  trustedHandle('idleproject:portable', () => portable)
  trustedHandle('idleproject:getUpdateStatus', getUpdateStatus)
  trustedHandle('idleproject:getWhatsNew', () => whatsNewStore?.pending ?? null)
  trustedHandle('idleproject:ackWhatsNew', () => whatsNewStore?.acknowledge() ?? false)
  trustedHandle('idleproject:updateCommand', (command) => {
    if (!validateCommand('update', command)) rejectPayload()
    return handleUpdateCommand(command as UpdateCommand)
  }, 1)
}

async function settleInheritedProfile(): Promise<void> {
  await completeLegacyProfileTransition(snapshot, async id => {
    if (!extensionCenter) throw Error('Extension center unavailable during profile transition')
    await browserCoordinator?.revokeAccount(id)
    await browserCoordinator?.waitForRelease(id)
    await extensionCenter.revokeAccount(id)
    await wipeRemovedAccountSession(id)
  })
}

function startMetricsScheduler(): () => void {
  const metricsInterval=setInterval(() => {
    const win=mainWindow
    if(!win){pauseMetrics();return}
    try {
      runMetricsTick(
        ()=>mainWindow===win && !win.isDestroyed() && !win.webContents.isDestroyed() &&
          shouldSampleMetrics(win.isVisible(),win.isMinimized(),win.webContents.isCrashed()),
        ()=>collectMetrics(liveViews(),{accounts:snapshot.accounts,shell:win.webContents}),
        payload=>win.webContents.send('idleproject:metrics',payload),
        pauseMetrics
      )
    } catch { pauseMetrics(); recordDiagnostic('metrics-failed') }
  }, 1000)
  const stop=()=>{clearInterval(metricsInterval);resetMetrics();app.removeListener('will-quit',stop)}
  app.once('will-quit',stop)
  return stop
}

async function openBrowserCoordinator(config:BrowserCoordinatorConfig|null):Promise<void>{
  browserCoordinator=await BrowserExtensionCoordinator.open(config,{
    getAccount:id=>{const account=snapshot.accounts[id],tab=snapshot.tabs.find(t=>t.id===account?.tabId);return account&&tab?{account,tab}:null},
    closeDocument:retireBrowserExtensionDocument,
    prepareReopen:binding=>prepareBrowserPreferenceReopen(binding,()=>workspaceReady&&!importing&&!quitPending&&!updatePreparing&&
      !pendingRemovals.size&&!pendingSessionClears.size&&!cacheMaintenance.busy),
    // If native teardown cannot be requested, never leave foreign scripts in a
    // stale live page. This is a fatal, fail-closed runtime condition.
    onFatal:durableBlock=>{
      recordDiagnostic('extension-failed')
      if(!durableBlock)console.error('Browser extension emergency marker unavailable')
      app.exit(1)
    }
  })
  if(browserCoordinator)setBrowserExtensionLifecycle(browserCoordinator.lifecycle,browserCoordinator)
}
function startBrowserCoordinator():void{
  if(browserCoordinator){
    browserCoordinator.start()
    const wake=()=>browserCoordinator?.wake()
    powerMonitor.on('resume',wake)
    app.once('will-quit',()=>powerMonitor.removeListener('resume',wake))
  }
}
async function prepareUpdateShutdown():Promise<void>{
  if (quitPending || importing || !workspaceReady || pendingRemovals.size || pendingSessionClears.size || cacheMaintenance.busy) throw new Error('Workspace busy')
  cacheMaintenance.cancel()
  updatePreparing = true
  supportReview.invalidate()
  quitPending = true
  extensionCenter?.invalidateAll()
  browserCoordinator?.pause()
  cancelRecovery()
  cancelSaveTimer()
  await browserCoordinator?.waitForRelease()
  await persistCurrent()
  await flushAll(!!browserCoordinator)
  await Promise.race([flushDiagnostics(), new Promise(resolve => setTimeout(resolve, 1500))])
  quitFlushed = true
}
function resumeUpdateShutdown():void{
  if (!updatePreparing) return
  updatePreparing = false
  quitPending = false
  quitFlushed = false
  browserCoordinator?.resume()
  scheduleSave()
}

async function startPrimary(): Promise<void> {
  if(browserExtensionVerify&&!browserPrimaryVerify){
    try{if(browserUpdatePhase==='fault')await verifyBrowserExtensionFaults();else if(browserUpdatePhase==='performance')await verifyBrowserExtensionPerformance();else if(browserUpdatePhase)await verifyBrowserExtensionUpdate(browserUpdatePhase);else await verifyBrowserExtensions();app.exit(0)}catch(error){console.error('Browser extension native fixture failed',error);app.exit(1)}
    return
  }
  recordDiagnostic('startup')
  marketplace=verifying?new MarketplaceCatalogService(join(app.getPath('userData'),'marketplace-verify'),null):createMarketplaceCatalogService(join(app.getPath('userData'),'marketplace'))
  const initialMarketplace=await marketplace.inspect()
  marketplaceTrustState=JSON.stringify([initialMarketplace.status,initialMarketplace.catalogDigest,initialMarketplace.revokedDigests])
  const openExtensionCenter = () => ExtensionCenter.open(app.getPath('userData'), app.getVersion(), () => snapshot,(pkg,source,operation)=>marketplace?.packageAllowed(pkg,source,operation)===true)
  // The isolated stable fixture owns the registry until seeding/validation completes.
  if (!upgradePhase) extensionCenter = await openExtensionCenter()
  if (verifying) {
    try {
      if (upgradePhase && upgradeFixture) {
        snapshot = await verifyUpgrade(upgradePhase, upgradeFixture)
        extensionCenter = await openExtensionCenter()
        workspaceReady = true
        if (!portable) {
          whatsNewStore = await installedWhatsNew(app.getPath('userData'), app.getAppPath(), app.getVersion(), upgradePhase !== 'seed')
          if (upgradePhase === 'check') {
            const expected = 'Added:\n- Isolated upgrade fixture ' + app.getVersion() + '.'
            if (whatsNewStore.pending?.version !== app.getVersion() || whatsNewStore.pending.notes !== expected) throw Error('Bundled upgrade notice mismatch')
            bindAppSession({ getSnapshot: () => snapshot, iconPath })
            installViewCallbacks()
            registerIpc()
            const visual = process.env.IDLEPROJECT_UPGRADE_VISUAL === '1' && isStableUpgradeFixture(upgradeFixture) && process.env.GITHUB_ACTIONS !== 'true'
            createWindow(visual)
            if (!mainWindow) throw Error('Upgrade verification shell unavailable')
            // Hidden partition probes remain alive until graceful quit; closing the visual shell must quit explicitly.
            if (visual) mainWindow.once('closed', () => app.quit())
            await verifyUpgradeNotice(mainWindow, expected, !visual)
            if (visual) {
              console.log('Isolated upgrade visual review ready; acknowledge and close the test window normally')
              return
            }
            if (whatsNewStore.pending !== null) throw Error('Upgrade notice acknowledgement failed')
          } else if (whatsNewStore.pending !== null) throw Error('Unexpected clean-install, restart or rollback notice')
          console.log('Verified bundled notice ' + upgradePhase)
        }
        beginQuit()
        return
      }
      if(browserPrimaryVerify){
        await verifyBrowserExtensionPrimary(async config=>{
          const loaded=await loadSnapshot();snapshot=loaded.snapshot
          if(loaded.source!=='new'||snapshot.tabs.length||Object.keys(snapshot.accounts).length)throw Error('Primary fixture requires empty workspace')
          await openBrowserCoordinator(config)
          workspaceReady=true
          bindAppSession({getSnapshot:()=>snapshot,iconPath})
          installViewCallbacks();registerIpc();createWindow(false)
          if(!mainWindow)throw Error('Missing primary fixture window')
          startBrowserCoordinator()
          return mainWindow
        },prepareUpdateShutdown,resumeUpdateShutdown)
        beginQuit();return
      }
      if(!restartPhase&&!cachePhase) await verifyPersistence()
      const loaded = await loadSnapshot()
      snapshot = loaded.snapshot
      await settleInheritedProfile()
      workspaceReady = true
      // The launcher always supplies an isolated profile. Never probe the user's active workspace.
      if (process.env.IDLEPROJECT_VERIFY_RESULT === '1' && (portable || process.env.IDLEPROJECT_VERIFY_PROFILE)) {
        bindAppSession({ getSnapshot: () => snapshot, iconPath })
        installViewCallbacks()
        if (process.env.IDLEPROJECT_VERIFY_PERFORMANCE !== '1') await seedHubFixture(app.getPath('userData'))
        if (!restartPhase && !cachePhase && process.env.IDLEPROJECT_VERIFY_PERFORMANCE !== '1') {
          whatsNewStore = new WhatsNewStore(app.getPath('userData'))
          await whatsNewStore.initialize(app.getVersion(), true, 'Added:\n- Isolated release notice fixture.')
        }
        registerIpc()
        createWindow(false)
        if (!mainWindow) throw new Error('Verification shell unavailable')
        if (process.env.IDLEPROJECT_VERIFY_PERFORMANCE === '1') {
          await verifyPerformance(mainWindow)
          beginQuit()
          return
        }
        if(cachePhase&&cacheNonce){
          if(cachePhase==='seed'){
            if(loaded.source!=='new'||snapshot.tabs.length!==0)throw Error('Cache fixture seed must be empty')
            await verifyCacheMaintenance(mainWindow,cacheNonce)
          }else await verifyCacheRestart(mainWindow,snapshot,cacheNonce)
          beginQuit()
          return
        }
        if(restartPhase && restartFixture){
          await verifyCatalogRestart(mainWindow,snapshot,loaded.source,restartPhase,restartFixture)
          beginQuit()
          return
        }
        await verifyUi(mainWindow,(id,contents)=>extensionCenter?.verificationCompanion(id,contents),()=>extensionCenter?.verificationEnableLive(),startMetricsScheduler)
        await verifyCoreSecurity(mainWindow, preloadPath)
        await verifyExtensionRegistry(app.getVersion())
        await verifyExtensionIsolation(mainWindow)
        await verifyCapabilityBroker(app.getVersion())
        await verifyPokeIdleHud(app.getVersion())
      }
      const code = await verifyIsolation()
      if (code === 0) {
        beginQuit()
      } else app.exit(code)
    } catch (error) {
      console.error('Isolation verification failed', error)
      app.exit(1)
    }
    return
  }

  if (process.platform === 'darwin') {
    app.dock?.setIcon(nativeImage.createFromPath(iconPath))
  }

  const loaded = await loadSnapshot()
  snapshot = loaded.snapshot
  await openBrowserCoordinator(browserExtensionConfiguration)
  await settleInheritedProfile()
  if (loaded.source === 'backup') {
    recordDiagnostic('workspace-backup-recovered')
    showDiagnostic('runtimeWorkspaceRecovered','workspace-backup-recovered')
  }
  // Persist a validated legacy migration before running views; original files remain intact.
  if (loaded.source === 'legacy-encrypted' || loaded.source === 'legacy-plain' || loaded.source === 'legacy-empty' || loaded.source === 'backup') await saveSnapshot(snapshot)
  workspaceReady = true
  if (app.isPackaged && process.platform === 'win32' && process.arch === 'x64' && !portable) {
    whatsNewStore = await installedWhatsNew(app.getPath('userData'), app.getAppPath(), app.getVersion(), loaded.source !== 'new')
  }
  if (portable && snapshot.launchAtStartup) snapshot = { ...snapshot, launchAtStartup: false }
  bindAppSession({
    getSnapshot: () => snapshot,
    iconPath
  })
  syncSleepBlock(snapshot)
  if (canLaunchAtStartup(portable) && snapshot.launchAtStartup) {
    app.setLoginItemSettings({ openAtLogin: true })
  }

  installViewCallbacks()

  bindAccountLoop({
    commitAll: actions => {
      try { commitAll(actions) } catch (error) {
        if (!(error instanceof CacheBusyError)) throw error
        sendIssue('renderer-operation')
      }
    },
    getSnapshot: () => snapshot,
    overlayOpen: stageOverlayOpen,
    chromeEditable: stageChromeEditable
  })

  registerIpc()
  createWindow()
  syncViews(snapshot)
  startBrowserCoordinator()
  mainWindow?.webContents.once('did-finish-load', () => {
    startUpdater({
      isPackaged: app.isPackaged,
      platform: process.platform,
      arch: process.arch,
      portable,
      verifying,
      send: (status) => {
        const contents = mainWindow?.webContents
        if (contents && !contents.isDestroyed() && !contents.isCrashed()) {
          try { contents.send('idleproject:update', status) } catch { /* shell may be closing */ }
        }
      },
      persist: prepareUpdateShutdown,
      resume: resumeUpdateShutdown,
      onQuitForUpdate: () => {
        recordDiagnostic('shutdown')
        stopSleepBlock()
      }
    })
  })

  startMetricsScheduler()
}

if (!gotTheLock) {
  app.quit()
} else {
  let fatalPending = false
  process.on('uncaughtException', () => {
    if (fatalPending) return
    fatalPending = true
    cacheMaintenance.cancel()
    supportReview.invalidate()
    quitPending = true
    extensionCenter?.invalidateAll()
    cancelRecovery()
    cancelSaveTimer()
    recordDiagnostic('main-fatal')
    // Unknown main-process state is not safe to persist. Keep the last valid disk snapshot.
    void Promise.race([flushDiagnostics(), new Promise(resolve => setTimeout(resolve, 1500))]).finally(() => {
      if (!verifying) showDiagnostic('runtimeFatal','main-fatal')
      app.exit(1)
    })
  })
  process.on('unhandledRejection', () => { recordDiagnostic('main-rejection'); sendIssue('renderer-operation') })
  app.on('second-instance', focusOrRestoreMainWindow)
  app.whenReady().then(() => {
    void startPrimary().catch((error) => {
      recordDiagnostic('startup-failed')
      console.error('Startup failed', error instanceof Error ? error.name : 'Unknown error')
      showDiagnostic('runtimeStartupFailed','startup-failed')
      void flushDiagnostics().finally(() => app.exit(1))
    })
  })
  app.on('before-quit', (event) => {
    if (quitFlushed || !workspaceReady) return
    event.preventDefault()
    if (importing) { quitAfterImport = true; return }
    if (quitPending) return
    cacheMaintenance.cancel()
    supportReview.invalidate()
    quitPending = true
    extensionCenter?.invalidateAll()
    browserCoordinator?.pause()
    cancelRecovery()
    cancelSaveTimer()
    void (async () => {
      for (;;) {
        try {
          await cacheMaintenance.waitForIdle()
          await Promise.allSettled([...pendingRemovals,...pendingSessionClears.values()])
          await browserCoordinator?.waitForRelease()
          await persistCurrent()
          await flushAll(!!browserCoordinator)
          if (verifying) {
            await writeFile(join(app.getPath('userData'), 'isolation-result.json'), JSON.stringify({ ok: true, portable, shutdown: true, version: app.getVersion() }))
          }
          break
        } catch {
          recordDiagnostic('shutdown-failed')
          if (verifying) { app.exit(1); return }
          const result = await dialog.showMessageBox({ type: 'error', title: 'IdleProject',
            message: 'Unable to finish saving the workspace.', detail: 'Retry saving, or explicitly exit with the last saved data.',
            buttons: ['Retry', 'Exit without saving'], defaultId: 0, cancelId: 0 })
          if (result.response === 1) break
        }
      }
      recordDiagnostic('shutdown')
      await Promise.race([flushDiagnostics(), new Promise(resolve => setTimeout(resolve, 1500))])
      stopSleepBlock()
      quitFlushed = true
      app.quit()
    })().catch(() => {
      recordDiagnostic('shutdown-failed')
      quitPending = false
      browserCoordinator?.resume()
      showDiagnostic('runtimeShutdownFailed','shutdown-failed')
    })
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    } else {
      destroyAllViews()
    }
  })
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
      syncViews(snapshot)
    }
  })
}
