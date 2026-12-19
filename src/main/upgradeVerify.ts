import { app, BrowserWindow, session } from 'electron'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { partitionForAccount } from '@shared/partition'
import { applyAction, emptySnapshot } from '@shared/workspace'
import type { WorkspaceSnapshot } from '@shared/types'
import { loadSnapshot, saveSnapshot } from './persistence'

export type UpgradePhase = 'seed' | 'check' | 'reopen' | 'rollback'
type Fixture = { nonce: string; first: string; second: string; portable: boolean }
const origin = 'https://example.invalid'
const ids = ['r6-account-a', 'r6-account-b']
const tabId = 'r6-tab'

/** Check the isolated directory before assigning Electron's userData or sessionData. */
export function guardUpgradeProfile(profile: string | undefined, portable: boolean, phase: UpgradePhase): Fixture {
  if (!profile || !/^[a-f0-9]{32}$/.test(process.env.IDLEPROJECT_UPGRADE_NONCE ?? '')) throw new Error('Upgrade fixture requires an isolated profile')
  const resolved = realpathSync.native(profile)
  const parent = dirname(resolved)
  if (basename(resolved) !== (portable ? 'IdleProject-data' : 'profile') ||
      !/^idleproject-upgrade-[A-Za-z0-9]+$/.test(basename(parent)) ||
      relative(realpathSync.native(tmpdir()), dirname(parent)) !== '' || !lstatSync(profile).isDirectory()) throw new Error('Unsafe upgrade fixture directory')
  const marker = join(parent, 'upgrade-fixture.json')
  const stat = lstatSync(marker)
  if (!stat.isFile() || stat.size > 1024) throw new Error('Invalid upgrade fixture marker')
  const data = JSON.parse(readFileSync(marker, 'utf8')) as Fixture
  if (data.nonce !== process.env.IDLEPROJECT_UPGRADE_NONCE || data.portable !== portable ||
      data.first !== '0.1.1-r6.1' || data.second !== '0.1.1-r6.2' ||
      app.getVersion() !== (phase === 'check' || phase === 'reopen' ? data.second : data.first)) throw new Error('Upgrade fixture version or identity mismatch')
  return data
}

export async function verifyUpgrade(phase: UpgradePhase, fixture: Fixture): Promise<WorkspaceSnapshot> {
  const root = app.getPath('userData')
  const loaded = await loadSnapshot()
  let snapshot = loaded.snapshot
  if (phase === 'seed') {
    if (loaded.source !== 'new') throw new Error('Upgrade seed requires an unused workspace')
    snapshot = applyAction(emptySnapshot(), { type: 'tab/create', id: tabId, name: 'Upgrade fixture', baseUrl: origin })
    for (const id of ids) snapshot = applyAction(snapshot, { type: 'account/create', tabId, id, name: id })
    await saveSnapshot(snapshot)
    snapshot = applyAction(snapshot, { type: 'prefs/theme', theme: 'light' })
    snapshot = applyAction(snapshot, { type: 'prefs/locale', locale: 'es' })
    snapshot = applyAction(snapshot, { type: 'tab/layout', id: tabId, layout: 'columns' })
    snapshot = applyAction(snapshot, { type: 'account/setMuted', id: ids[0], muted: true })
    snapshot = applyAction(snapshot, { type: 'account/setZoom', id: ids[1], zoomFactor: 1.25 })
    await saveSnapshot(snapshot)
  } else {
    const previous = JSON.parse(await readFile(join(root, 'upgrade-seeded.json'), 'utf8'))
    if (previous.nonce !== fixture.nonce || previous.version !== fixture.first || loaded.source !== 'primary' ||
        snapshot.theme !== 'light' || snapshot.locale !== 'es' || snapshot.tabs.length !== 1 || snapshot.tabs[0].id !== tabId || snapshot.tabs[0].layout !== 'columns' || snapshot.accounts[ids[0]]?.muted !== true || snapshot.accounts[ids[1]]?.zoomFactor !== 1.25 ||
        snapshot.tabs[0].accountOrder.join(',') !== ids.join(',') || Object.keys(snapshot.accounts).length !== 2 ||
        ids.some(id => snapshot.accounts[id]?.name !== id || snapshot.accounts[id]?.tabId !== tabId)) throw new Error('Persisted upgrade workspace mismatch')
    // Read the retained backup, without replacing it or recovering over the primary.
    const backup = JSON.parse(await readFile(join(root, 'workspace.store.bak'), 'utf8'))
    if (backup.format !== 1 || !backup.payload || !backup.sha256) throw new Error('Upgrade backup missing')
  }
  // Leave hidden windows alive until the normal graceful quit. Closing the final window can quit the app early.
  for (const [index, id] of ids.entries()) {
    const ses = session.fromPartition(partitionForAccount(id))
    const expected = fixture.nonce + '-' + index
    ses.protocol.handle('idleproject-iso', () => new Response('<!doctype html><title>Upgrade fixture</title>', { headers: { 'content-type': 'text/html; charset=utf-8' } }))
    const win = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true, nodeIntegration: false, contextIsolation: true } })
    await win.loadURL('idleproject-iso://upgrade/')
    if (phase === 'seed') {
      await ses.cookies.set({ url: origin, name: 'upgrade-fixture', value: expected, expirationDate: Date.now() / 1000 + 3600, path: '/' })
      await win.webContents.executeJavaScript('localStorage.setItem("upgrade-fixture",' + JSON.stringify(expected) + ')')
    }
    const cookie = (await ses.cookies.get({ url: origin, name: 'upgrade-fixture' }))[0]?.value
    const storage = await win.webContents.executeJavaScript('localStorage.getItem("upgrade-fixture")')
    if (cookie !== expected || storage !== expected) throw new Error('Persistent partition mismatch')
    ses.flushStorageData()
    await ses.cookies.flushStore()
  }
  if (phase === 'seed') await writeFile(join(root, 'upgrade-seeded.json'), JSON.stringify({ nonce: fixture.nonce, version: app.getVersion() }), { flag: 'wx' })
  await writeFile(join(root, 'upgrade-result.json'), JSON.stringify({ phase, version: app.getVersion(), portable: fixture.portable, ok: true, accounts: 2 }))
  console.log('Verified upgrade fixture ' + phase + ' ' + app.getVersion() + ' with two isolated persistent accounts')
  return snapshot
}
