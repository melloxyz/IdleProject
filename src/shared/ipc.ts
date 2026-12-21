import type {MarketplaceInstallRequest} from './marketplace/request'
import type { MarketplaceCommand, MarketplaceView } from './marketplace/view'
import type { WorkspaceAction } from './workspace'
import type { ExtensionCommand, CenterResult } from './extensions/center'
import type { BrowserCommand, BrowserCommandResult } from './browserExtensions/contract'
import type { CompanionCommand, CompanionResult } from './extensions/companion'
import type { CatalogLaunchRequest } from './catalog/launch'
import type { MetricsPayload, NavigationState, StageReport, WorkspaceSnapshot } from './types'
import type { UpdateCommand, UpdateStatus, WhatsNew } from './updateStatus'
import type { RuntimeIssue } from './resilience'
import type { SupportMetadata } from './support'
import type { SecurityPolicyResult } from './securityPolicy'
import type { SupportReviewRequest,SupportPreview,SupportExportRequest,SupportExportResult } from './supportReview'
import type { PublicReviewRequest,PublicPreview,PublicHandoffRequest,PublicHandoffResult } from './supportPublic'
import type { CatalogSnapshot, CatalogRefreshMode } from './catalog/status'
import type { CacheRow, CacheReview, CacheRun } from './cacheMaintenance'

export type NavCommand =
  | { kind: 'back'; accountId: string }
  | { kind: 'forward'; accountId: string }
  | { kind: 'reload'; accountId: string }
  | { kind: 'reload-tab'; tabId: string }
  | { kind: 'home'; accountId: string }
  | { kind: 'load'; accountId: string; url: string }

export type WindowCommand = 'min' | 'max' | 'close' | 'isMaximized' | 'quit'

export type IdleProjectAPI = {
  companionCommand: (command: CompanionCommand) => Promise<CompanionResult>
  marketplaceInstall: (request:MarketplaceInstallRequest) => Promise<CenterResult>
  marketplaceCommand: (command: MarketplaceCommand) => Promise<MarketplaceView>
  extensionCommand: (command: ExtensionCommand) => Promise<CenterResult>
  browserExtensionCommand: (command: BrowserCommand) => Promise<BrowserCommandResult>
  onExtensionChanged: (handler: () => void) => () => void
  getCatalogSnapshot: () => Promise<CatalogSnapshot>
  refreshCatalog: (mode: CatalogRefreshMode) => Promise<CatalogSnapshot>
  getCatalogImage: (id: string) => Promise<string | null>
  launchCatalogGame: (request: CatalogLaunchRequest, confirmation: string) => Promise<WorkspaceSnapshot>
  getState: () => Promise<WorkspaceSnapshot>
  dispatch: (action: WorkspaceAction) => Promise<WorkspaceSnapshot>
  navigate: (command: NavCommand) => Promise<void>
  clearSession: (accountId: string) => Promise<void>
  cacheInspect: (ids: string[]) => Promise<CacheRow[] | null>
  cachePrepare: (ids: string[]) => Promise<CacheReview | null>
  cacheExecute: (token: string) => Promise<CacheRun>
  cacheCancel: () => Promise<void>
  onCacheProgress: (handler: (progress: { completed: number; total: number }) => void) => () => void
  reportStage: (report: StageReport) => void
  windowControl: (command: WindowCommand) => Promise<boolean>
  exportWorkspace: () => Promise<boolean>
  importWorkspace: () => Promise<boolean>
  exportGameList: () => Promise<boolean>
  importGameList: () => Promise<boolean>
  getVersion: () => Promise<string>
  getPlatform: () => Promise<NodeJS.Platform>
  getSupportMetadata: () => Promise<SupportMetadata>
  prepareSupportReport: (request:SupportReviewRequest) => Promise<SupportPreview|null>
  exportSupportReport: (request:SupportExportRequest) => Promise<SupportExportResult>
  preparePublicSupportReport: (request:PublicReviewRequest) => Promise<PublicPreview|null>
  handoffPublicSupportReport: (request:PublicHandoffRequest) => Promise<PublicHandoffResult>
  retryPublicSupportReport: (request:PublicHandoffRequest) => Promise<PublicHandoffResult>
  openSecurityPolicy: () => Promise<SecurityPolicyResult>
  invalidateSupportReport: () => Promise<void>
  isPortable: () => Promise<boolean>
  openDiagnostics: () => Promise<boolean>
  reportRuntimeIssue: (issue: 'renderer-boundary' | 'renderer-operation') => Promise<void>
  onRuntimeIssue: (handler: (issue: RuntimeIssue) => void) => () => void
  onState: (handler: (snapshot: WorkspaceSnapshot) => void) => () => void
  onMetrics: (handler: (metrics: MetricsPayload | null) => void) => () => void
  onNavigation: (handler: (nav: NavigationState) => void) => () => void
  onUpdate: (handler: (status: UpdateStatus) => void) => () => void
  getUpdateStatus: () => Promise<UpdateStatus>
  getWhatsNew: () => Promise<WhatsNew | null>
  ackWhatsNew: () => Promise<boolean>
  updateCommand: (command: UpdateCommand) => Promise<void>
}

declare global {
  interface Window {
    idleproject: IdleProjectAPI
  }
}

export {}
