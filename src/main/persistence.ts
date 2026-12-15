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

export function checkpointSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
  if (!store) return Promise.reject(new Error('Workspace not loaded'))
  return store.checkpoint(snapshot)
}

export function saveSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
  if (!store) return Promise.reject(new Error('Workspace not loaded'))
  return store.save(snapshot)
}

/** Complete only inherited operations before startup can expose an account. */
export async function completeLegacyProfileTransition(snapshot: WorkspaceSnapshot, cleanup: (id: string) => Promise<void>): Promise<void> {
  if (!store) throw Error('Workspace not loaded')
  await store.completeLegacyTransition(snapshot, cleanup)
}
