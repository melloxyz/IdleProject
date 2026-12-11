import { app, safeStorage } from 'electron'
import { WorkspaceStore, type LoadResult, type WorkspaceCrypto } from '@shared/workspaceStore'
import type { WorkspaceSnapshot } from '@shared/types'

export const workspaceCrypto: WorkspaceCrypto = {
  available: async () => safeStorage.isAsyncEncryptionAvailable(),
  encrypt: async text => safeStorage.encryptStringAsync(text),
  decrypt: async bytes => {
    const decoded = await safeStorage.decryptStringAsync(bytes)
    return { text: decoded.result, shouldReEncrypt: decoded.shouldReEncrypt }
  }
}

let store: WorkspaceStore | undefined
export async function loadSnapshot(): Promise<LoadResult> {
  store = new WorkspaceStore(app.getPath('userData'), workspaceCrypto)
  return store.load()
}

export function retireAccounts(ids: readonly string[]): Promise<void> {
  if (!store) return Promise.reject(new Error('Workspace not loaded'))
  return store.retireAccounts(ids)
}
export function finishRetirements(ids: readonly string[]): Promise<void> {
  if (!store) return Promise.reject(new Error('Workspace not loaded'))
  return store.finishRetirements(ids)
}
export function pendingRetirements(): string[] {
  if (!store) throw new Error('Workspace not loaded')
  return store.pendingRetirements()
}

export function beginSessionClear(id: string): Promise<void> {
  if (!store) return Promise.reject(new Error('Workspace not loaded'))
  return store.beginSessionClear(id)
}
export function finishSessionClear(id: string): Promise<void> {
  if (!store) return Promise.reject(new Error('Workspace not loaded'))
  return store.finishSessionClear(id)
}
export function pendingSessionClears(): string[] {
  return store?.pendingSessionClears() ?? []
}

export function checkpointSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
  if (!store) return Promise.reject(new Error('Workspace not loaded'))
  return store.checkpoint(snapshot)
}

export function saveSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
  if (!store) return Promise.reject(new Error('Workspace not loaded'))
  return store.save(snapshot)
}
