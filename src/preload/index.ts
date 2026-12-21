import { contextBridge, ipcRenderer } from 'electron'
import type { IdleProjectAPI } from '@shared/ipc'
import type { NavCommand, WindowCommand } from '@shared/ipc'
import type { MetricsPayload, NavigationState, StageReport, WorkspaceSnapshot } from '@shared/types'
import type { UpdateCommand, UpdateStatus } from '@shared/updateStatus'
import type { WorkspaceAction } from '@shared/workspace'
import type { RuntimeIssue } from '@shared/resilience'

const api: IdleProjectAPI = {
  companionCommand: command => ipcRenderer.invoke('idleproject:companionCommand', command),
  marketplaceInstall: request => ipcRenderer.invoke('idleproject:marketplaceInstall',request),
  marketplaceCommand: command => ipcRenderer.invoke('idleproject:marketplaceCommand', command),
  extensionCommand: command => ipcRenderer.invoke('idleproject:extensionCommand', command),
  browserExtensionCommand: command => ipcRenderer.invoke('idleproject:browserExtensionCommand', command),
  onExtensionChanged: handler => {
    const listen=()=>handler()
    ipcRenderer.on('idleproject:extensionChanged',listen)
    return ()=>ipcRenderer.removeListener('idleproject:extensionChanged',listen)
  },
  getCatalogSnapshot: () => ipcRenderer.invoke('idleproject:catalogSnapshot'),
  refreshCatalog: mode => ipcRenderer.invoke('idleproject:catalogRefresh', mode),
  getCatalogImage: id => ipcRenderer.invoke('idleproject:catalogImage', id),
  launchCatalogGame: (request, confirmation) => ipcRenderer.invoke('idleproject:catalogLaunch', request, confirmation),
  getState: () => ipcRenderer.invoke('idleproject:getState'),
  dispatch: (action: WorkspaceAction) => ipcRenderer.invoke('idleproject:dispatch', action),
  navigate: (command: NavCommand) => ipcRenderer.invoke('idleproject:navigate', command),
  clearSession: (accountId: string) => ipcRenderer.invoke('idleproject:clearSession', accountId),
  cacheInspect: ids => ipcRenderer.invoke('idleproject:cacheInspect', ids),
  cachePrepare: ids => ipcRenderer.invoke('idleproject:cachePrepare', ids),
  cacheExecute: token => ipcRenderer.invoke('idleproject:cacheExecute', token),
  cacheCancel: () => ipcRenderer.invoke('idleproject:cacheCancel'),
  onCacheProgress: handler => {
    const listen = (_event: unknown, progress: {completed:number;total:number}) => handler(progress)
    ipcRenderer.on('idleproject:cacheProgress', listen)
    return () => ipcRenderer.removeListener('idleproject:cacheProgress', listen)
  },
  reportStage: (report: StageReport) => {
    ipcRenderer.send('idleproject:reportStage', report)
  },
  windowControl: (command: WindowCommand) => ipcRenderer.invoke('idleproject:window', command),
  exportWorkspace: () => ipcRenderer.invoke('idleproject:export'),
  importWorkspace: () => ipcRenderer.invoke('idleproject:import'),
  exportGameList: () => ipcRenderer.invoke('idleproject:exportGames'),
  importGameList: () => ipcRenderer.invoke('idleproject:importGames'),
  getVersion: () => ipcRenderer.invoke('idleproject:version'),
  getPlatform: () => ipcRenderer.invoke('idleproject:platform'),
  getSupportMetadata: () => ipcRenderer.invoke('idleproject:supportMetadata'),
  prepareSupportReport: request => ipcRenderer.invoke('idleproject:prepareSupportReport',request),
  exportSupportReport: request => ipcRenderer.invoke('idleproject:exportSupportReport',request),
  preparePublicSupportReport: request => ipcRenderer.invoke('idleproject:preparePublicSupportReport',request),
  handoffPublicSupportReport: request => ipcRenderer.invoke('idleproject:handoffPublicSupportReport',request),
  retryPublicSupportReport: request => ipcRenderer.invoke('idleproject:retryPublicSupportReport',request),
  openSecurityPolicy: (...args:[]) => ipcRenderer.invoke('idleproject:openSecurityPolicy',...args),
  invalidateSupportReport: () => ipcRenderer.invoke('idleproject:invalidateSupportReport'),
  isPortable: () => ipcRenderer.invoke('idleproject:portable'),
  openDiagnostics: () => ipcRenderer.invoke('idleproject:openDiagnostics'),
  reportRuntimeIssue: issue => ipcRenderer.invoke('idleproject:reportRuntimeIssue', issue),
  onRuntimeIssue: handler => {
    const listen = (_event: unknown, issue: RuntimeIssue) => handler(issue)
    ipcRenderer.on('idleproject:runtimeIssue', listen)
    return () => ipcRenderer.removeListener('idleproject:runtimeIssue', listen)
  },
  onState: (handler) => {
    const listen = (_event: unknown, snapshot: WorkspaceSnapshot) => handler(snapshot)
    ipcRenderer.on('idleproject:state', listen)
    return () => ipcRenderer.removeListener('idleproject:state', listen)
  },
  onMetrics: (handler) => {
    const listen = (_event: unknown, metrics: MetricsPayload | null) => handler(metrics)
    ipcRenderer.on('idleproject:metrics', listen)
    return () => ipcRenderer.removeListener('idleproject:metrics', listen)
  },
  onNavigation: (handler) => {
    const listen = (_event: unknown, nav: NavigationState) => handler(nav)
    ipcRenderer.on('idleproject:navigation', listen)
    return () => ipcRenderer.removeListener('idleproject:navigation', listen)
  },
  onUpdate: (handler) => {
    const listen = (_event: unknown, status: UpdateStatus) => handler(status)
    ipcRenderer.on('idleproject:update', listen)
    return () => ipcRenderer.removeListener('idleproject:update', listen)
  },
  getUpdateStatus: () => ipcRenderer.invoke('idleproject:getUpdateStatus'),
  getWhatsNew: () => ipcRenderer.invoke('idleproject:getWhatsNew'),
  ackWhatsNew: () => ipcRenderer.invoke('idleproject:ackWhatsNew'),
  updateCommand: (command: UpdateCommand) => ipcRenderer.invoke('idleproject:updateCommand', command)
}

contextBridge.exposeInMainWorld('idleproject', api)
