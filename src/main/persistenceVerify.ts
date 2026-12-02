import { app, safeStorage } from 'electron'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkspaceStore, STORE_FILE } from '@shared/workspaceStore'
import { emptySnapshot } from '@shared/workspace'
import { workspaceCrypto } from './persistence'

export async function verifyPersistence(): Promise<void> {
  const dir = await mkdtemp(join(app.getPath('userData'), 'persistence-probe-'))
  try {
    const first = emptySnapshot()
    const next = { ...first, theme: 'light' as const }
    if (await workspaceCrypto.available()) {
      // A synthetic legacy fixture verifies the documented compatibility path.
      // The deprecated synchronous method is used only here, never for production saves.
      await writeFile(join(dir, 'workspace.enc'), safeStorage.encryptString(JSON.stringify(first)))
      const legacy = new WorkspaceStore(dir, workspaceCrypto)
      if ((await legacy.load()).source !== 'legacy-encrypted') throw new Error('Legacy migration failed')
      await legacy.save(first)
    }
    const store = new WorkspaceStore(dir, workspaceCrypto)
    await store.load()
    await store.save(first)
    await store.save(next)
    const reload = new WorkspaceStore(dir, workspaceCrypto)
    if ((await reload.load()).snapshot.theme !== 'light') throw new Error('Persistence round trip failed')
    await writeFile(join(dir, STORE_FILE), 'synthetic damaged workspace')
    const recovered = new WorkspaceStore(dir, workspaceCrypto)
    const loaded = await recovered.load()
    if (loaded.source !== 'backup' || loaded.snapshot.theme !== 'dark') throw new Error('Backup recovery failed')
    await recovered.save(loaded.snapshot)
    console.log('Verified real persistence: async safeStorage, legacy compatibility (when available), atomic saves and reload, backup recovery')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
