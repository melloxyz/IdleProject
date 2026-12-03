import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const script = resolve('scripts/release-assets.mjs')
const version: string = JSON.parse(readFileSync('package.json', 'utf8')).version
const prefix = 'IdleProject-' + version
const linux = prefix + '-linux-x86_64.AppImage'

describe('Linux release asset contract', () => {
  it('collects the AppImage name emitted by electron-builder for x64', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'idleproject-release-'))
    try {
      writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version }))
      mkdirSync(join(cwd, 'dist'))
      const payload = Buffer.alloc(1_000_000, 0x5a)
      writeFileSync(join(cwd, 'dist', linux), payload)
      execFileSync(process.execPath, [script, 'collect', 'linux-x64'], { cwd, stdio: 'pipe' })
      expect(readFileSync(join(cwd, 'release-assets', linux)).equals(payload)).toBe(true)
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  })
  it('rejects a missing canonical artifact instead of accepting a different name', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'idleproject-release-'))
    try {
      writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version }))
      mkdirSync(join(cwd, 'dist'))
      writeFileSync(join(cwd, 'dist', prefix + '-linux-x64.AppImage'), Buffer.alloc(1_000_000))
      expect(() => execFileSync(process.execPath, [script, 'collect', 'linux-x64'], { cwd, stdio: 'pipe' })).toThrow()
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  })
})
