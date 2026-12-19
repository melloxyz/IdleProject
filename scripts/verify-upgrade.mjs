import { spawn, execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

const first = '0.1.1-r6.1'
const second = '0.1.1-r6.2'
const [directory, mode] = process.argv.slice(2)
if (process.platform !== 'win32' || !directory || !['--portable', '--nsis', '--unpacked'].includes(mode)) throw new Error('Expected Windows fixture directory and --portable, --nsis or --unpacked')
const portable = mode === '--portable'
const unpacked = mode === '--unpacked'
if (mode === '--nsis' && (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')) throw new Error('NSIS installation is restricted to disposable GitHub-hosted Windows runners')
const artifact = (version) => unpacked ? resolve(directory, version, 'win-unpacked', 'IdleProject.exe') : resolve(directory, version, 'IdleProject-' + version + '-' + (portable ? 'portable' : 'setup') + '-x64.exe')
const root = await mkdtemp(join(await realpath(tmpdir()), 'idleproject-upgrade-'))
const profile = join(root, portable ? 'IdleProject-data' : 'profile')
const nonce = randomBytes(16).toString('hex')

async function digest(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

async function run(path, args, env, timeoutMs) {
  const child = spawn(path, args, { env, stdio: 'inherit', windowsHide: true })
  const timer = setTimeout(() => {
    if (child.pid) {
      try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', timeout: 15000, windowsHide: true }) }
      catch { child.kill() }
    }
  }, timeoutMs)
  try {
    const exit = await new Promise((resolveExit, reject) => {
      child.once('error', reject)
      child.once('exit', (code, signal) => resolveExit({ code, signal }))
    })
    if (exit.code !== 0 || exit.signal) throw new Error('Fixture process failed: ' + basename(path) + ' (' + exit.code + ')')
  } finally { clearTimeout(timer) }
}

async function probe(executable, phase, version) {
  for (const name of ['upgrade-result.json', 'isolation-result.json']) await rm(join(profile, name), { force: true })
  const env = { ...process.env, IDLEPROJECT_VERIFY_RESULT: '1', IDLEPROJECT_UPGRADE_NONCE: nonce }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.PORTABLE_EXECUTABLE_DIR
  delete env.IDLEPROJECT_VERIFY_PROFILE
  if (!portable) env.IDLEPROJECT_VERIFY_PROFILE = profile
  await run(executable, ['--verify-isolation', '--verify-upgrade-' + phase], env, 120_000)
  const result = JSON.parse(await readFile(join(profile, 'upgrade-result.json'), 'utf8'))
  const shutdown = JSON.parse(await readFile(join(profile, 'isolation-result.json'), 'utf8'))
  if (result.ok !== true || result.phase !== phase || result.version !== version || result.portable !== portable || result.accounts !== 2 ||
      shutdown.ok !== true || shutdown.shutdown !== true || shutdown.version !== version || shutdown.portable !== portable) throw new Error('Upgrade or shutdown evidence mismatch')
  for (const name of ['workspace.store.json', 'workspace.store.bak']) {
    const record = JSON.parse(await readFile(join(profile, name), 'utf8'))
    if (record.format !== 1 || createHash('sha256').update(Buffer.from(record.payload, 'base64')).digest('hex') !== record.sha256) throw new Error('Workspace integrity mismatch')
  }
  if (!portable) {
    const marker = JSON.parse(await readFile(join(profile, 'release-seen.json'), 'utf8'))
    if (marker.version !== (phase === 'seed' ? first : second)) throw new Error('Release notice marker mismatch')
  }
  console.log('Verified ' + (portable ? 'Portable' : unpacked ? 'unpacked package' : 'installed NSIS') + ' ' + phase + ' ' + version + ' and graceful shutdown')
}

try {
  await mkdir(profile)
  await writeFile(join(root, 'upgrade-fixture.json'), JSON.stringify({ nonce, first, second, portable }), { flag: 'wx' })
  const a = artifact(first), b = artifact(second)
  const aHash = await digest(a), bHash = await digest(b)
  if (aHash === bHash) throw new Error('Expected distinct fixture builds')
  if (portable) {
    const old = join(root, basename(a)), next = join(root, basename(b))
    await copyFile(a, old)
    await probe(old, 'seed', first)
    const backup = join(root, 'profile-backup')
    await cp(profile, backup, { recursive: true, errorOnExist: true, force: false })
    await copyFile(b, next)
    if (await digest(old) !== aHash || await digest(next) !== bHash) throw new Error('Portable copy mismatch')
    await probe(next, 'check', second)
    if (await digest(old) !== aHash) throw new Error('Previous portable executable modified')
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
    await cp(backup, profile, { recursive: true, errorOnExist: true, force: false })
    await probe(old, 'rollback', first)
  } else if (unpacked) {
    await probe(a, 'seed', first)
    // Model an existing pre-notice profile: only remove the synthetic acknowledgement.
    await rm(join(profile, 'release-seen.json'))
    await probe(b, 'check', second)
    await probe(b, 'reopen', second)
    await probe(a, 'rollback', first)
    if (await digest(a) !== aHash || await digest(b) !== bHash) throw new Error('Unpacked fixture changed')
  } else {
    const install = join(root, 'install')
    if (/\s/.test(install)) throw new Error('NSIS fixture install path must not contain whitespace')
    const installed = join(install, 'IdleProject.exe')
    await run(a, ['/S', '/currentuser', '/D=' + install], process.env, 180_000)
    await probe(installed, 'seed', first)
    await rm(join(profile, 'release-seen.json'))
    await run(b, ['/S', '/currentuser', '/D=' + install], process.env, 180_000)
    await probe(installed, 'check', second)
    await probe(installed, 'reopen', second)
    await run(a, ['/S', '/currentuser', '/D=' + install], process.env, 180_000)
    await probe(installed, 'rollback', first)
    // The runner is disposable; no local production profile or installation is used.
  }
  console.log('Verified real two-build ' + (portable ? 'Portable upgrade and offline rollback' : unpacked ? 'unpacked profile transition and rollback (no installer executed)' : 'NSIS installer upgrade and rollback'))
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
}
