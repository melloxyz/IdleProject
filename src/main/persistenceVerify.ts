import { app, safeStorage, session } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkspaceStore, STORE_FILE, LEGACY_RETIREMENTS_FILE } from '@shared/workspaceStore'
import { partitionForAccount } from '@shared/partition'
import { wipeRemovedAccountSession } from './views'
import { applyAction, emptySnapshot } from '@shared/workspace'
import { workspaceCrypto } from './persistence'

export async function verifyPersistence(): Promise<void> {
  const dir = await mkdtemp(join(app.getPath('userData'), 'persistence-probe-'))
  try {
    const emptyLegacyDir = await mkdtemp(join(dir, 'empty-legacy-'))
    await writeFile(join(emptyLegacyDir, 'workspace.enc'), Buffer.alloc(0))
    const emptyLegacy = new WorkspaceStore(emptyLegacyDir, workspaceCrypto)
    const emptyLoaded = await emptyLegacy.load()
    if (emptyLoaded.source !== 'legacy-empty') throw new Error('Empty legacy recovery failed')
    await emptyLegacy.save(emptyLoaded.snapshot)
    if ((await new WorkspaceStore(emptyLegacyDir, workspaceCrypto).load()).source !== 'primary') throw new Error('Empty legacy migration failed')
    console.log('Verified empty legacy profile recovery')
    const first = emptySnapshot()
    const next = { ...first, theme: 'light' as const }
    // The legacy and asynchronous providers have separate availability contracts.
    // Headless Linux can support the new provider without a legacy OS keyring.
    const asyncAvailable = await workspaceCrypto.available()
    const legacyAvailable = typeof safeStorage.isEncryptionAvailable === 'function' &&
      typeof safeStorage.encryptString === 'function' && safeStorage.isEncryptionAvailable()
    if (asyncAvailable && legacyAvailable) {
      // A synthetic legacy fixture verifies the documented compatibility path.
      // The deprecated synchronous method is used only here, never for production saves.
      await writeFile(join(dir, 'workspace.enc'), safeStorage.encryptString(JSON.stringify(first)))
      const legacy = new WorkspaceStore(dir, workspaceCrypto)
      if ((await legacy.load()).source !== 'legacy-encrypted') throw new Error('Legacy migration failed')
      await legacy.save(first)
      console.log('Verified legacy synchronous encryption migration')
    } else {
      console.log('Legacy encryption migration fixture unavailable (async=' + asyncAvailable + ', sync=' + legacyAvailable + '); current store and backup tests still required')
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
    console.log('Verified real persistence: current provider, atomic saves and reload, backup recovery')
    // Disposable verification profile, random partitions, no game network requests.
    const migratedDir = await mkdtemp(join(dir, 'published-profile-'))
    const removed = randomUUID(), cleared = randomUUID(), neighbor = randomUUID(), tab = randomUUID()
    const origin = 'https://fixture.invalid'
    const ids = [removed, cleared, neighbor]
    let fixture = applyAction(emptySnapshot(), {type:'tab/create',id:tab,name:'Fixture',baseUrl:origin})
    for (const id of ids) {
      fixture = applyAction(fixture, {type:'account/create',id,tabId:tab,name:'Fixture'})
      fixture = applyAction(fixture, {type:'account/setStatus',id,status:'running'})
    }
    fixture.lastRunningAccountIds = ids
    try {
      const original = new WorkspaceStore(migratedDir, workspaceCrypto)
      await original.load()
      await original.save(fixture)
      await writeFile(join(migratedDir, LEGACY_RETIREMENTS_FILE), JSON.stringify({format:1,entries:[[removed,'pending'],[cleared,'clear-pending']]}))
      for (const id of ids) {
        const cookies = session.fromPartition(partitionForAccount(id)).cookies
        await cookies.set({url:origin,name:'fixture',value:id})
        await cookies.flushStore()
      }
      const migration = new WorkspaceStore(migratedDir, workspaceCrypto)
      const {snapshot} = await migration.load()
      if (snapshot.accounts[removed] || snapshot.accounts[cleared]?.status !== 'closed' ||
          snapshot.accounts[neighbor]?.status !== 'running' || snapshot.lastRunningAccountIds.join(',') !== neighbor) throw Error('Legacy transition state mismatch')
      await migration.completeLegacyTransition(snapshot, wipeRemovedAccountSession)
      for (const id of ids) {
        const cookies = await session.fromPartition(partitionForAccount(id)).cookies.get({url:origin,name:'fixture'})
        if (id === neighbor ? cookies.length !== 1 || cookies[0].value !== id : cookies.length !== 0) throw Error('Legacy transition cookie mismatch')
      }
      const reloaded = (await new WorkspaceStore(migratedDir, workspaceCrypto).load()).snapshot
      if (reloaded.accounts[removed] || reloaded.accounts[cleared]?.status !== 'closed' || !reloaded.accounts[neighbor]) throw Error('Legacy transition reload mismatch')
      console.log('Verified legacy profile transition: native cookie cleanup, neighbor preserved, canonical reload')
    } finally {
      for (const id of ids) await wipeRemovedAccountSession(id)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
