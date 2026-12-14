import { app, BrowserWindow, session } from 'electron'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { validateRemovalMarker } from '@shared/historicalRemovalPolicy'
import { partitionForAccount } from '@shared/partition'
import { RETIRED_ACCOUNTS_FILE } from '@shared/workspaceStore'

function requireFixture(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid disposable historical removal verification')
}

function readFixture(path: string) {
  const stat = lstatSync(path)
  requireFixture(stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= 1024)
  return readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
}

function directory(path: string) {
  requireFixture(lstatSync(path).isDirectory() && relative(path, realpathSync.native(path)) === '')
  return path
}

export function guardHistoricalRemoval(profile: string | undefined, portable: boolean) {
  const env = process.env
  const flags = process.argv.filter(arg => arg.startsWith('--verify-')).sort()
  requireFixture(app.isPackaged && flags.join() === '--verify-historical-removal,--verify-isolation' &&
    env.IDLEPROJECT_VERIFY_RESULT === '1' && !env.IDLEPROJECT_VERIFY_PERFORMANCE &&
    env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted' &&
    env.GITHUB_REPOSITORY === 'melloxyz/IdleProject' && env.RUNNER_TEMP && env.IDLEPROJECT_REMOVAL_ROOT &&
    profile && portable === !env.IDLEPROJECT_VERIFY_PROFILE)
  const root = directory(env.IDLEPROJECT_REMOVAL_ROOT)
  requireFixture(/^ipu-[a-f0-9]{8}$/.test(basename(root)) && relative(realpathSync.native(env.RUNNER_TEMP), dirname(root)) === '')
  const expected = portable ? join(root, 'IdleProject-data')
    : process.platform === 'linux' ? join(root, 'config', 'IdleProject')
    : process.platform === 'darwin' ? join(root, 'home', 'Library', 'Application Support', 'IdleProject')
    : join(app.getPath('appData'), 'IdleProject')
  requireFixture(relative(expected, profile) === '' && directory(profile))
  const fixture = directory(join(root, 'fixture'))
  const marker: unknown = JSON.parse(readFixture(join(fixture, 'removal-check.json')))
  const owner = readFixture(join(profile, '.as4-removal-owner'))
  requireFixture(owner === env.IDLEPROJECT_REMOVAL_NONCE)
  const journal: unknown = JSON.parse(readFixture(join(profile, RETIRED_ACCOUNTS_FILE)))
  requireFixture(validateRemovalMarker(marker, app.getVersion(), owner, readFixture(join(fixture, 'port.txt')), journal))
  const audit = JSON.parse(readFixture(join(fixture, 'audit-empty-A-reader-config.json')))
  requireFixture(audit?.partition === marker.accountId && audit.origin === marker.origin &&
    audit.electronVersion === process.versions.electron)
  for (const phase of ['seed-A', 'audit-empty-A']) {
    const receipt = JSON.parse(readFixture(join(fixture, phase + '.json')))
    requireFixture(receipt?.phase === phase && receipt.ok === true && receipt.cookie === true && receipt.storage === true)
  }
  requireFixture(!readdirSync(profile, { recursive: true, withFileTypes: true }).some(entry => entry.isSymbolicLink()))
  const receipt = join(fixture, 'candidate-empty-A.json')
  requireFixture(!existsSync(receipt))
  return { ...marker, receipt, profile }
}

export async function verifyHistoricalRemoval(check: ReturnType<typeof guardHistoricalRemoval>) {
  const partition = partitionForAccount(check.accountId)
  const ses = session.fromPartition(partition)
  const path = ses.getStoragePath()
  requireFixture(path && relative(join(check.profile, 'Partitions', partition.slice('persist:'.length)), path) === '')
  requireFixture((await ses.cookies.get({})).length === 0)

  // Serve an inert document at the original origin without contacting a server or executing fixture scripts.
  let served = false
  ses.protocol.handle('http', request => {
    if (request.url !== check.origin || request.method !== 'GET' || served) return Response.error()
    served = true
    return new Response('<!doctype html><title>Storage check</title>', {
      headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': "default-src 'none'" }
    })
  })
  const win = new BrowserWindow({ show: false, webPreferences: {
    session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false
  } })
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    await win.loadURL(check.origin)
    requireFixture(served && win.webContents.getURL() === check.origin && win.webContents.session === ses)
    const empty: unknown = await win.webContents.executeJavaScript(`(async () =>
      localStorage.length === 0 && (await indexedDB.databases()).length === 0 &&
      (await caches.keys()).length === 0 && (await navigator.serviceWorker.getRegistrations()).length === 0
    )()`)
    requireFixture(empty === true && (await ses.cookies.get({})).length === 0)
    writeFileSync(check.receipt, JSON.stringify({
      phase: 'candidate-empty-A', nonce: check.nonce, version: check.version, ok: true, cookie: true, storage: true
    }), { flag: 'wx' })
  } finally {
    win.destroy()
    ses.protocol.unhandle('http')
  }
}
