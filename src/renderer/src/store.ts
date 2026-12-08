import { create } from 'zustand'
import type { CatalogEntry } from '@shared/catalog/types'
import { nextHubView, initialHubView } from '@shared/catalog/hubView'
import type { ShortcutCommand } from '@shared/shortcuts'
import type { MetricsPayload, NavigationState, WorkspaceSnapshot } from '@shared/types'
import type { UpdateStatus } from '@shared/updateStatus'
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
  | { id: 'settings'; tab?: 'updates' | 'extensions' }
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
  hubOpen: boolean
  hydrated: boolean
  setHubOpen: (value: boolean) => void
  metrics: MetricsPayload | null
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
  setMetrics: (metrics: MetricsPayload) => void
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
  hubOpen: true,
  hydrated: false,
  setHubOpen: hubOpen => set(state => ({ hubOpen: hubOpen || initialHubView(state.snapshot.tabs) })),
  metrics: null,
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
  setSnapshot: (snapshot) => set(state => ({ snapshot, hydrated: true, hubOpen: state.hydrated ? nextHubView(state.hubOpen, state.snapshot.activeTabId, snapshot.activeTabId, snapshot.tabs) : initialHubView(snapshot.tabs) })),
  setMetrics: (metrics) => set({ metrics }),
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
  if (action.type === 'tab/activate' || action.type === 'tab/create' || action.type === 'tab/reopen') store.setHubOpen(false)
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
