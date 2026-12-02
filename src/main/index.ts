import { BrowserWindow, Menu, app, dialog, ipcMain, nativeImage, protocol, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { mkdirSync } from 'node:fs'
import { canLaunchAtStartup, portableDataPath } from '@shared/portable'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isTrustedShell, isWebUrl } from '@shared/security'
import { validateAccountId, validateAction, validateCommand, validateNavigation, validateStage } from '@shared/ipcValidation'
import { configureSessionPolicy } from './securityPolicy'
import iconPath from '../../assets/icon.png?asset'
import type { WindowCommand } from '@shared/ipc'
import type { UpdateCommand } from '@shared/updateStatus'
import type { WorkspaceSnapshot } from '@shared/types'
import { normalizeUrl } from '@shared/urls'
import { accountIdsToWipe, applyAction, emptySnapshot, exportGameList, exportMetadata, gameListImportActions, parseGameList, snapshotFromImport, type WorkspaceAction } from '@shared/workspace'
import { attachAccountLoop, bindAccountLoop } from './accountLoop'
import { verifyIsolation } from './isolationVerify'
import { verifyCoreSecurity } from './securityVerify'
import { collectMetrics } from './metrics'
import { loadSnapshot, saveSnapshot } from './persistence'
import {
  attachMainWindow,
  beginQuit,
  bindAppSession,
  detachMainWindow,
  focusOrRestoreMainWindow,
  syncDismissedSession
} from './appSession'
import { stopSleepBlock, syncSleepBlock } from './sleepBlock'
import { handleUpdateCommand, startUpdater } from './updater'
import {
  applyStage,
  clearAccountSession,
  destroyAllViews,
  flushAll,
  liveViews,
  navigate,
  restartView,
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
    if (!trustedSender(event) || args.length !== count) throw new Error('IPC request rejected')
    return handler(...args)
  })
}

function rejectPayload(): never { throw new Error('Invalid IPC payload') }
let snapshot: WorkspaceSnapshot = emptySnapshot()
let saveTimer: NodeJS.Timeout | null = null

function scheduleSave(): void {
  if (saveTimer) {
    clearTimeout(saveTimer)
  }
  saveTimer = setTimeout(() => {
    saveSnapshot(snapshot).catch((error) => console.error('persist failed', error))
  }, 250)
}

function broadcast(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('idleproject:state', snapshot)
  }
}

function applyDispatchEffects(action: WorkspaceAction, before: WorkspaceSnapshot): void {
  if (action.type === 'prefs/launchAtStartup') {
    app.setLoginItemSettings({ openAtLogin: action.value })
  }
  for (const id of accountIdsToWipe(before, action)) {
    void clearAccountSession(id)
  }
}

function afterSnapshotWrite(): void {
  syncViews(snapshot)
  syncSleepBlock(snapshot)
  syncDismissedSession(snapshot)
  broadcast()
  scheduleSave()
}

function commitAll(actions: WorkspaceAction[]): WorkspaceSnapshot {
  if (actions.length === 0) {
    return snapshot
  }
  for (const action of actions) {
    if (action.type === 'prefs/launchAtStartup' && !canLaunchAtStartup(portable)) continue
    const before = snapshot
    snapshot = applyAction(snapshot, action)
    applyDispatchEffects(action, before)
  }
  afterSnapshotWrite()
  return snapshot
}

function commit(action: WorkspaceAction): WorkspaceSnapshot {
  return commitAll([action])
}

function createWindow(reveal = true): void {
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

  mainWindow.on('ready-to-show', () => { if (reveal) mainWindow?.show() })
  mainWindow.on('resized', persistBounds)
  mainWindow.on('moved', persistBounds)
  mainWindow.on('closed', () => {
    detachMainWindow()
    setChromeWindow(null)
    mainWindow = null
  })

  const contents = mainWindow.webContents
  configureSessionPolicy(contents.session, false)
  contents.on('will-frame-navigate', (event) => {
    if (!isTrustedShell(event.url, shellUrl, event.isMainFrame, true)) event.preventDefault()
  })
  contents.on('will-redirect', (event) => {
    if (!isTrustedShell(event.url, shellUrl, event.isMainFrame, true)) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.setWindowOpenHandler((details) => {
    if (isWebUrl(details.url)) shell.openExternal(details.url).catch(() => undefined)
    return { action: 'deny' }
  })

  mainWindow.loadURL(shellUrl).catch(() => undefined)
}

function persistBounds(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return
  }
  const bounds = mainWindow.getBounds()
  commit({ type: 'window/bounds', bounds })
}

const JSON_FILE_FILTER = [{ name: 'JSON', extensions: ['json'] }]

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
  trustedHandle('idleproject:getState', () => snapshot)
  trustedHandle('idleproject:dispatch', (action) => {
    if (!validateAction(action, snapshot)) rejectPayload()
    return commit(action)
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
  trustedHandle('idleproject:clearSession', async (accountId) => {
    if (!validateAccountId(accountId, snapshot)) rejectPayload()
    await clearAccountSession(accountId)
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
    await writeFile(filePath, JSON.stringify(exportMetadata(snapshot), null, 2), 'utf8')
    return true
  })
  trustedHandle('idleproject:import', async () => {
    const file = await chooseJsonOpenPath('Import workspace')
    if (!file) {
      return false
    }
    snapshot = snapshotFromImport(JSON.parse(await readFile(file, 'utf8')))
    afterSnapshotWrite()
    return true
  })
  trustedHandle('idleproject:exportGames', async () => {
    try {
      const filePath = await chooseJsonSavePath('Export game list', 'idleproject-games.json')
      if (!filePath) {
        return false
      }
      await writeFile(filePath, JSON.stringify(exportGameList(snapshot)), 'utf8')
      return true
    } catch {
      return false
    }
  })
  trustedHandle('idleproject:importGames', async () => {
    try {
      const file = await chooseJsonOpenPath('Import game list')
      if (!file) {
        return false
      }
      const tabs = parseGameList(JSON.parse(await readFile(file, 'utf8')))
      if (tabs.length === 0) {
        return false
      }
      commitAll(gameListImportActions(snapshot, tabs))
      return true
    } catch {
      return false
    }
  })
  trustedHandle('idleproject:version', () => app.getVersion())
  trustedHandle('idleproject:platform', () => process.platform)
  trustedHandle('idleproject:portable', () => portable)
  trustedHandle('idleproject:updateCommand', (command) => {
    if (!validateCommand('update', command)) rejectPayload()
    return handleUpdateCommand(command as UpdateCommand)
  }, 1)
}

async function startPrimary(): Promise<void> {
  if (verifying) {
    try {
      // The launcher always supplies an isolated profile. Never probe the user's active workspace.
      if (process.env.IDLEPROJECT_VERIFY_RESULT === '1' && (portable || process.env.IDLEPROJECT_VERIFY_PROFILE)) {
        registerIpc()
        createWindow(false)
        if (!mainWindow) throw new Error('Verification shell unavailable')
        await verifyCoreSecurity(mainWindow, preloadPath)
      }
      const code = await verifyIsolation()
      if (process.env.IDLEPROJECT_VERIFY_RESULT === '1') {
        await writeFile(join(app.getPath('userData'), 'isolation-result.json'), JSON.stringify({ ok: code === 0, portable }))
      }
      app.exit(code)
    } catch (error) {
      console.error('Isolation verification failed', error)
      app.exit(1)
    }
    return
  }

  if (process.platform === 'darwin') {
    app.dock?.setIcon(nativeImage.createFromPath(iconPath))
  }

  snapshot = await loadSnapshot(portable)
  if (portable && snapshot.launchAtStartup) snapshot = { ...snapshot, launchAtStartup: false }
  bindAppSession({
    getSnapshot: () => snapshot,
    iconPath
  })
  syncSleepBlock(snapshot)
  if (canLaunchAtStartup(portable) && snapshot.launchAtStartup) {
    app.setLoginItemSettings({ openAtLogin: true })
  }

  const lastTouch = new Map<string, number>()
  setViewCallbacks({
    navigation: (nav) => mainWindow?.webContents.send('idleproject:navigation', nav),
    activity: (accountId, at) => {
      const previous = lastTouch.get(accountId) ?? 0
      if (at - previous < 4000) {
        return
      }
      lastTouch.set(accountId, at)
      commit({ type: 'account/touch', id: accountId, at })
    },
    crash: (accountId) => {
      const account = snapshot.accounts[accountId]
      if (account?.status === 'running') {
        restartView(account)
      }
    }
  })

  bindAccountLoop({
    commitAll,
    getSnapshot: () => snapshot,
    overlayOpen: stageOverlayOpen,
    chromeEditable: stageChromeEditable
  })

  registerIpc()
  createWindow()
  syncViews(snapshot)
  mainWindow?.webContents.once('did-finish-load', () => {
    startUpdater({
      isPackaged: app.isPackaged,
      platform: process.platform,
      send: (status) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('idleproject:update', status)
        }
      },
      persist: async () => {
        if (saveTimer) {
          clearTimeout(saveTimer)
          saveTimer = null
        }
        await Promise.all([saveSnapshot(snapshot), flushAll()])
      }
    })
  })

  setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return
    }
    const payload = collectMetrics(liveViews())
    mainWindow.webContents.send('idleproject:metrics', payload)
  }, 1000)
}

if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', focusOrRestoreMainWindow)
  app.whenReady().then(() => {
    void startPrimary().catch((error) => {
      console.error('Startup failed', error)
      dialog.showErrorBox('IdleProject', 'Could not open the workspace. Existing data was not overwritten.')
      app.exit(1)
    })
  })
  app.on('before-quit', () => {
    stopSleepBlock()
    if (verifying) return
    void flushAll()
    void saveSnapshot(snapshot)
  })
  app.on('window-all-closed', () => {
    destroyAllViews()
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
      syncViews(snapshot)
    }
  })
}
