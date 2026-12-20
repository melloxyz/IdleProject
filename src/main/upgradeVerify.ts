import { app, BrowserWindow, session } from 'electron'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { partitionForAccount } from '@shared/partition'
import { applyAction, emptySnapshot } from '@shared/workspace'
import type { WorkspaceSnapshot } from '@shared/types'
import { loadSnapshot, saveSnapshot } from './persistence'
import { ExtensionRegistry, REGISTRY_FILE } from './extensions/registry'
import { CompanionConsentStore, REFRESH_FILE } from './extensions/pokeidle/consentStore'

export type UpgradePhase = 'seed' | 'check' | 'reopen' | 'rollback'
type Fixture = { nonce: string; first: string; second: string; portable: boolean }
const origin = 'https://example.invalid'
const legacyIds = ['r6-account-a', 'r6-account-b']
const stableIds = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
export const isStableUpgradeFixture = (fixture: Fixture): boolean => fixture.first === '0.4.901' && fixture.second === '0.4.902'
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
      (!(data.first === '0.1.1-r6.1' && data.second === '0.1.1-r6.2') && !isStableUpgradeFixture(data)) ||
      app.getVersion() !== (phase === 'check' || phase === 'reopen' ? data.second : data.first)) throw new Error('Upgrade fixture version or identity mismatch')
  return data
}

/** Only called after the exact synthetic stable pair and isolated profile are guarded. */
async function verifyStableMods(root: string, phase: UpgradePhase, fixture: Fixture, snapshot: WorkspaceSnapshot): Promise<void> {
  const registry = await ExtensionRegistry.open(root, app.getVersion(), id => snapshot.accounts[id] ? new URL(snapshot.accounts[id].homeUrl).origin : undefined)
  const modId = 'fixture.upgrade'
  const refresh = await CompanionConsentStore.open(root, 'refresh-preference-v1', REFRESH_FILE)
  const hash = async (name: string) => createHash('sha256').update(await readFile(join(root, name))).digest('hex')
  const marker = join(root, 'upgrade-mods-seeded.json')
  if (phase === 'seed') {
    if (registry.list().length !== 0 || refresh.has(stableIds[0]) || refresh.has(stableIds[1])) throw Error('Stable Mod fixture requires unused configuration')
    const panel = Buffer.from(JSON.stringify({ title: 'Synthetic upgrade Mod', text: 'Configuration continuity fixture' }))
    const manifest = { schemaVersion: 1, id: modId, version: '1.0.0', engine: '>=0.4.0 <1.0.0', name: { en: 'Synthetic upgrade Mod' }, description: { en: 'Verification only' }, scope: { kind: 'game', origins: [origin] }, permissions: ['panel.render'], files: [{ path: 'panel.json', size: panel.length, sha256: createHash('sha256').update(panel).digest('hex') }] }
    const path = join(root, 'upgrade-fixture.idleext')
    await writeFile(path, JSON.stringify({ format: 1, entries: [{ path: 'manifest.json', base64: Buffer.from(JSON.stringify(manifest)).toString('base64') }, { path: 'panel.json', base64: panel.toString('base64') }] }), { flag: 'wx' })
    const review = await registry.review(path)
    await registry.install(path, { digest: review.digest, previousDigest: review.previousDigest })
    await registry.enable(modId, stableIds[0], origin, ['panel.render'], review.digest)
    await refresh.allow(stableIds[0])
    await writeFile(marker, JSON.stringify({ nonce: fixture.nonce, packageDigest: review.digest, registryDigest: await hash(REGISTRY_FILE), refreshDigest: await hash(REFRESH_FILE) }), { flag: 'wx' })
  }
  const expected = JSON.parse(await readFile(marker, 'utf8'))
  const entries = registry.list()
  const entry = entries[0]
  const consent = registry.consent(modId, stableIds[0])
  if (expected.nonce !== fixture.nonce || entries.length !== 1 || entry.manifest.id !== modId || entry.manifest.version !== '1.0.0' ||
      !entry.compatible || entry.blocked || entry.provenance !== 'local-unverified' || entry.digest !== expected.packageDigest ||
      entry.consents.length !== 1 || consent?.accountId !== stableIds[0] || consent.origin !== origin || consent.permissions.join(',') !== 'panel.render' ||
      registry.consent(modId, stableIds[1]) !== null || registry.panel(modId, entry.digest)?.title !== 'Synthetic upgrade Mod' ||
      !refresh.has(stableIds[0]) || refresh.has(stableIds[1]) ||
      await hash(REGISTRY_FILE) !== expected.registryDigest || await hash(REFRESH_FILE) !== expected.refreshDigest) throw Error('Persisted stable Mod configuration mismatch')
  console.log('Verified stable Mod package, isolated account consent, panel and Companion refresh preference ' + phase)
}

export async function verifyUpgrade(phase: UpgradePhase, fixture: Fixture): Promise<WorkspaceSnapshot> {
  const root = app.getPath('userData')
  const ids = isStableUpgradeFixture(fixture) ? stableIds : legacyIds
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
  if (isStableUpgradeFixture(fixture)) await verifyStableMods(root, phase, fixture, snapshot)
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
