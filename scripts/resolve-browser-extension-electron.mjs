import { accessSync, constants, lstatSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const expectedVersion = '45.6.0'

function hasControlCharacter(value) {
  return [...value].some((character) => {
    const code = character.charCodeAt(0)
    return code < 32 || (code >= 127 && code <= 159)
  })
}

// CI-only resolver. The injected require/platform are used by synthetic tests;
// the command-line entry point always resolves the installed native package.
export function writeElectronPath(requireModule, platform, outputPath, overrideDistPath = process.env.ELECTRON_OVERRIDE_DIST_PATH) {
  if (platform !== 'linux' && platform !== 'darwin') throw new Error('Unsupported native Electron platform')
  if (overrideDistPath) throw new Error('ELECTRON_OVERRIDE_DIST_PATH is not allowed')
  if (typeof outputPath !== 'string' || !isAbsolute(outputPath) || hasControlCharacter(outputPath)) {
    throw new Error('Invalid Electron evidence path')
  }
  const metadata = requireModule('electron/package.json')
  if (metadata.version !== expectedVersion) throw new Error('Unexpected Electron package version')
  const packageRoot = realpathSync(dirname(requireModule.resolve('electron/package.json')))
  const expected = platform === 'linux'
    ? join(packageRoot, 'dist', 'electron')
    : join(packageRoot, 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
  // require() may emit download/install diagnostics. Use only its return value.
  const executable = requireModule('electron')
  if (typeof executable !== 'string' || !isAbsolute(executable) || hasControlCharacter(executable)) {
    throw new Error('Invalid Electron executable path')
  }
  if (executable !== expected) throw new Error('Unexpected Electron executable path')
  if (!lstatSync(executable).isFile() || realpathSync(executable) !== expected) {
    throw new Error('Electron executable must be a regular file at its canonical installed path')
  }
  accessSync(executable, constants.X_OK)
  writeFileSync(outputPath, executable + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 })
  return executable
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.length !== 3) throw new Error('Expected one Electron evidence output path')
  writeElectronPath(createRequire(import.meta.url), process.platform, process.argv[2])
  console.log('Verified canonical installed Electron executable path')
}
