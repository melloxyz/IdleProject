import { create } from 'zustand'
import { recoverNotice } from '@shared/compactMetrics'
import type { CatalogEntry } from '@shared/catalog/types'
import { initialPage, nextPage, requestedPage, type AppPage, type ModsSection } from '@shared/catalog/appPage'
import type { ShortcutCommand } from '@shared/shortcuts'
import type { MetricsPayload, NavigationState, WorkspaceSnapshot } from '@shared/types'
import type { UpdateStatus, WhatsNew } from '@shared/updateStatus'
import type { RuntimeIssue } from '@shared/resilience'
import type { SupportContext } from '@shared/support'
import { activeAccount, emptySnapshot, type WorkspaceAction } from '@shared/workspace'

export type DialogCommand =
  | { type: 'workspace'; action: WorkspaceAction }
  | { type: 'clear-session'; accountId: string }

export type DialogKind =
  | { id: 'none' }
  | { id: 'tab-create' }
  | { id: 'tab-rename'; tabId: string }
  | { id: 'tab-remove'; tabId: string }
  | { id: 'account-create' }
  | { id: 'catalog-launch'; entry: CatalogEntry; revision: number; referral: boolean }
  | { id: 'catalog-open'; entry: CatalogEntry; revision: number }
  | { id: 'account-rename'; accountId: string }
  | { id: 'settings'; tab?: 'updates' }
  | { id: 'whats-new'; notice: WhatsNew }
  | { id: 'support'; context?: SupportContext; returnFocus?: HTMLElement }
  | {
      id: 'confirm'
      title: string
      body: string
      danger?: boolean
      command: DialogCommand
    }

type AppStore = {
  snapshot: WorkspaceSnapshot
  page: AppPage
  modsSection: ModsSection
  hydrated: boolean
  setPage: (page: AppPage, section?: ModsSection) => void
  metrics: MetricsPayload | null
  metricsReceivedAt: number | null
  metricsPaused: boolean
  compactMetrics: boolean
  staleWarnings: boolean
  staleRecovery: number
  expired: boolean
  nav: Record<string, NavigationState>
  urlDraft: string
  urlFocused: boolean
  dialog: DialogKind
  platform: NodeJS.Platform
  portable: boolean
  version: string | null
  sidebarCollapsed: boolean
  shortcutCapturing: ShortcutCommand | null
  updateStatus: UpdateStatus
  popoverOpen: boolean
  runtimeIssue: RuntimeIssue | null
  setRuntimeIssue: (issue: RuntimeIssue | null) => void
  setSnapshot: (snapshot: WorkspaceSnapshot) => void
  setMetrics: (metrics: MetricsPayload | null) => void
  setUpdateStatus: (updateStatus: UpdateStatus) => void
  setNav: (nav: NavigationState) => void
  setUrlDraft: (value: string) => void
  setUrlFocused: (value: boolean) => void
  setDialog: (dialog: DialogKind) => void
  setMeta: (meta: { platform: NodeJS.Platform; version: string; portable: boolean }) => void
  setSidebarCollapsed: (value: boolean) => void
  setShortcutCapturing: (value: ShortcutCommand | null) => void
  setPopoverOpen: (popoverOpen: boolean) => void
}

export const useAppStore = create<AppStore>((set) => ({
  snapshot: emptySnapshot(),
  page: 'catalog',
  modsSection: 'installed',
  hydrated: false,
  setPage: (page, section) => set(state => ({ page: requestedPage(page, state.snapshot.tabs), modsSection: section ?? state.modsSection })),
  metrics: null,
  metricsReceivedAt: null,
  metricsPaused: false,
  compactMetrics: true,
  staleWarnings: true,
  staleRecovery: 0,
  expired: false,
  nav: {},
  urlDraft: '',
  urlFocused: false,
  dialog: { id: 'none' },
  platform: 'darwin',
  portable: false,
  version: null,
  sidebarCollapsed: false,
  shortcutCapturing: null,
  updateStatus: { phase: 'idle' },
  popoverOpen: false,
  runtimeIssue: null,
  setRuntimeIssue: runtimeIssue => set({ runtimeIssue }),
  setSnapshot: (snapshot) => set(state => {
    // Compare authoritative account membership, not the capped metric details.
    // Only topology changes invalidate the previous sample; the next native
    // sample restores freshness without marking the scheduler as paused.
    const previous=state.snapshot.accounts, next=snapshot.accounts
    const changed=state.metrics!==null && previous!==next &&
      (Object.keys(previous).length!==Object.keys(next).length ||
        Object.keys(previous).some(id=>
          !Object.hasOwn(next,id) ||
          previous[id].status!==next[id].status ||
          previous[id].tabId!==next[id].tabId))
    const metrics=changed?null:state.metrics
    return {snapshot,metrics,expired:changed?false:state.expired,staleRecovery:changed?0:state.staleRecovery,metricsReceivedAt:metrics?state.metricsReceivedAt:null,hydrated:true,page:state.hydrated?nextPage(state.page,state.snapshot.activeTabId,snapshot.activeTabId,snapshot.tabs):initialPage(snapshot.tabs)}
  }),
  setMetrics: metrics => set(state => ({
    metrics, metricsReceivedAt: metrics ? performance.now() : null, metricsPaused: metrics === null,
    expired:false,
    staleRecovery:metrics ? recoverNotice(state.staleRecovery,!!metrics.measurement?.coverage.complete) : 0
  })),
  setUpdateStatus: (updateStatus) => set({ updateStatus }),
  setNav: (nav) =>
    set((state) => ({
      nav: { ...state.nav, [nav.accountId]: nav },
      urlDraft: state.urlFocused ? state.urlDraft : nav.url
    })),
  setUrlDraft: (urlDraft) => set({ urlDraft }),
  setUrlFocused: (urlFocused) => set({ urlFocused }),
  setDialog: (dialog) => set(state => ({
    dialog: dialog.id === 'support' && state.dialog.id !== 'support'
      ? { ...dialog, returnFocus: document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : undefined }
      : dialog
  })),
  setMeta: (meta) => set(meta),
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  setShortcutCapturing: (shortcutCapturing) => set({ shortcutCapturing }),
  setPopoverOpen: (popoverOpen) => set({ popoverOpen })
}))

export async function dispatch(action: WorkspaceAction): Promise<WorkspaceSnapshot> {
  const snapshot = await window.idleproject.dispatch(action)
  const store = useAppStore.getState()
  store.setSnapshot(snapshot)
  if (action.type === 'tab/activate' || action.type === 'tab/create' || action.type === 'tab/reopen') store.setPage('game')
  if (!store.urlFocused) {
    const account = activeAccount(snapshot)
    const currentNav = account ? store.nav[account.id] : undefined
    store.setUrlDraft(currentNav?.url ?? account?.url ?? '')
  }
  return snapshot
}

export async function runDialogCommand(command: DialogCommand): Promise<void> {
  if (command.type === 'clear-session') {
    await window.idleproject.clearSession(command.accountId)
    return
  }
  await dispatch(command.action)
}
