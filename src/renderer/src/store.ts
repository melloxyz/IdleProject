import { create } from 'zustand'
import type { ShortcutCommand } from '@shared/shortcuts'
import type { MetricsPayload, NavigationState, WorkspaceSnapshot } from '@shared/types'
import type { UpdateStatus } from '@shared/updateStatus'
import type { RuntimeIssue } from '@shared/resilience'
import { activeAccount, emptySnapshot, type WorkspaceAction } from '@shared/workspace'

export type DialogCommand =
  | { type: 'workspace'; action: WorkspaceAction }
  | { type: 'clear-session'; accountId: string }

export type DialogKind =
  | { id: 'none' }
  | { id: 'tab-create' }
  | { id: 'tab-rename'; tabId: string }
  | { id: 'account-create' }
  | { id: 'account-rename'; accountId: string }
  | { id: 'settings'; tab?: 'updates' }
  | {
      id: 'confirm'
      title: string
      body: string
      danger?: boolean
      command: DialogCommand
    }

type AppStore = {
  snapshot: WorkspaceSnapshot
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
  setSnapshot: (snapshot) => set({ snapshot }),
  setMetrics: (metrics) => set({ metrics }),
  setUpdateStatus: (updateStatus) => set({ updateStatus }),
  setNav: (nav) =>
    set((state) => ({
      nav: { ...state.nav, [nav.accountId]: nav },
      urlDraft: state.urlFocused ? state.urlDraft : nav.url
    })),
  setUrlDraft: (urlDraft) => set({ urlDraft }),
  setUrlFocused: (urlFocused) => set({ urlFocused }),
  setDialog: (dialog) => set({ dialog }),
  setMeta: (meta) => set(meta),
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  setShortcutCapturing: (shortcutCapturing) => set({ shortcutCapturing }),
  setPopoverOpen: (popoverOpen) => set({ popoverOpen })
}))

export async function dispatch(action: WorkspaceAction): Promise<WorkspaceSnapshot> {
  const snapshot = await window.idleproject.dispatch(action)
  const store = useAppStore.getState()
  store.setSnapshot(snapshot)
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
