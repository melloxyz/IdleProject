import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { writeElectronPath } from './resolve-browser-extension-electron.mjs'

function fixture(t, options = {}) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'be1 electron path '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const packageRoot = join(root, 'node_modules', 'electron')
  const platform = options.platform ?? 'linux'
  const executable = platform === 'darwin'
    ? join(packageRoot, 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
    : join(packageRoot, 'dist', 'electron')
  mkdirSync(dirname(executable), { recursive: true })
  if (!options.missing) writeFileSync(executable, 'synthetic executable', { mode: 0o755 })
  writeFileSync(join(packageRoot, 'package.json'), JSON.stringify({ name: 'electron', version: options.version ?? '45.6.0', main: 'index.cjs' }))
  const value = Object.hasOwn(options, 'value') ? options.value : executable
  const source = options.fails
    ? 'throw new Error("synthetic install failure")'
    : 'console.log("Downloading Electron binary..."); console.error("synthetic install detail"); module.exports = ' + JSON.stringify(value)
  writeFileSync(join(packageRoot, 'index.cjs'), source)
  const output = join(root, 'electron-path.txt')
  const requireModule = createRequire(join(root, 'fixture.cjs'))
  return {
    root, packageRoot, platform, executable, output, requireModule,
    write: (platformOverride = platform, outputOverride = output, override = '') =>
      writeElectronPath(requireModule, platformOverride, outputOverride, override)
  }
}

function rejectWithoutOutput(f, action, pattern) {
  assert.throws(action, pattern)
  assert.equal(existsSync(f.output), false)
}

test('legacy stdout capture is corrupted, but first-use and warm path files are exact', (t) => {
  const f = fixture(t)
  const legacy = spawnSync(process.execPath, ['-p', 'require("electron")'], { cwd: f.root, encoding: 'utf8' })
  assert.equal(legacy.status, 0, legacy.stderr)
  assert.equal(legacy.stdout.trimEnd(), 'Downloading Electron binary...\n' + f.executable)
  assert.match(legacy.stderr, /synthetic install detail/)
  assert.notEqual(legacy.stdout.trimEnd(), f.executable)
  assert.equal(f.write(), f.executable)
  assert.equal(readFileSync(f.output, 'utf8'), f.executable + '\n')
  const warm = join(f.root, 'warm-path.txt')
  assert.equal(f.write(f.platform, warm), f.executable)
  assert.equal(readFileSync(warm, 'utf8'), f.executable + '\n')
})

test('validates the native macOS bundle path too', (t) => {
  const f = fixture(t, { platform: 'darwin' })
  assert.equal(f.write(), f.executable)
  assert.equal(readFileSync(f.output, 'utf8'), f.executable + '\n')
})

test('rejects invalid module exports without writing evidence', (t) => {
  for (const value of [null, {}, 123, '', 'relative/electron', 'x\npath', 'x\u0000path']) {
    const f = fixture(t, { value })
    rejectWithoutOutput(f, () => f.write(), /Invalid Electron executable path/)
  }
})

test('rejects an absolute path containing diagnostics or control characters', (t) => {
  const f = fixture(t)
  const noisy = fixture(t, { value: f.executable + '\nDownloading Electron binary...' })
  rejectWithoutOutput(noisy, () => noisy.write(), /Invalid Electron executable path/)
})

test('rejects wrong platform executable and path outside the installed package', (t) => {
  const f = fixture(t)
  rejectWithoutOutput(f, () => f.write('darwin'), /Unexpected Electron executable path/)
  const outside = fixture(t, { value: f.executable })
  rejectWithoutOutput(outside, () => outside.write(), /Unexpected Electron executable path/)
})

test('rejects unsupported platform, distribution override and wrong version', (t) => {
  const f = fixture(t)
  rejectWithoutOutput(f, () => f.write('win32'), /Unsupported native Electron platform/)
  rejectWithoutOutput(f, () => f.write('linux', f.output, f.root), /ELECTRON_OVERRIDE_DIST_PATH/)
  const wrongVersion = fixture(t, { version: '45.6.1' })
  rejectWithoutOutput(wrongVersion, () => wrongVersion.write(), /Unexpected Electron package version/)
})

test('rejects missing binary, directory, and a realpath escape through a directory alias', (t) => {
  const missing = fixture(t, { missing: true })
  rejectWithoutOutput(missing, () => missing.write(), /ENOENT/)
  const directory = fixture(t)
  unlinkSync(directory.executable)
  mkdirSync(directory.executable)
  rejectWithoutOutput(directory, () => directory.write(), /regular file/)
  const alias = fixture(t)
  const dist = join(alias.packageRoot, 'dist')
  const outside = join(alias.root, 'external-dist')
  renameSync(dist, outside)
  symlinkSync(outside, dist, process.platform === 'win32' ? 'junction' : 'dir')
  rejectWithoutOutput(alias, () => alias.write(), /canonical installed path/)
})

test('rejects a nonexecutable file on POSIX', { skip: process.platform === 'win32' }, (t) => {
  const f = fixture(t)
  chmodSync(f.executable, 0o644)
  rejectWithoutOutput(f, () => f.write(), /EACCES/)
})

test('fails closed for a throwing module and invalid or existing evidence path', (t) => {
  const failing = fixture(t, { fails: true })
  rejectWithoutOutput(failing, () => failing.write(), /synthetic install failure/)
  const f = fixture(t)
  rejectWithoutOutput(f, () => f.write('linux', 'relative-output.txt'), /Invalid Electron evidence path/)
  writeFileSync(f.output, 'previous evidence')
  assert.throws(() => f.write(), /EEXIST/)
  assert.equal(readFileSync(f.output, 'utf8'), 'previous evidence')
})

test('CLI anchors lookup to its installed package and uses the real platform', (t) => {
  const f = fixture(t, { platform: process.platform === 'darwin' ? 'darwin' : 'linux' })
  const cli = join(f.root, 'resolve-browser-extension-electron.mjs')
  copyFileSync(fileURLToPath(new URL('./resolve-browser-extension-electron.mjs', import.meta.url)), cli)
  const env = { ...process.env, ELECTRON_OVERRIDE_DIST_PATH: '' }
  const result = spawnSync(process.execPath, [cli, f.output], { cwd: tmpdir(), encoding: 'utf8', env })
  if (process.platform === 'win32') {
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Unsupported native Electron platform/)
    assert.equal(existsSync(f.output), false)
  } else {
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /Downloading Electron binary/)
    assert.equal(readFileSync(f.output, 'utf8'), f.executable + '\n')
    const overrideOutput = join(f.root, 'override-path.txt')
    const overridden = spawnSync(process.execPath, [cli, overrideOutput], {
      cwd: tmpdir(), encoding: 'utf8', env: { ...env, ELECTRON_OVERRIDE_DIST_PATH: f.root }
    })
    assert.notEqual(overridden.status, 0)
    assert.match(overridden.stderr, /ELECTRON_OVERRIDE_DIST_PATH/)
    assert.equal(existsSync(overrideOutput), false)
  }
})
