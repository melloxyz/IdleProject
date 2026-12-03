import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'

const script = resolve('scripts/release-assets.mjs')
const version = '0.1.0'
const prefix = 'IdleProject-' + version
const setup = prefix + '-setup-x64.exe'
const platforms = {
  'win-x64': [setup, prefix + '-portable-x64.exe', setup + '.blockmap'],
  'linux-x64': [prefix + '-linux-x86_64.AppImage'],
  'mac-x64': [prefix + '-mac-x64.dmg'],
  'mac-arm64': [prefix + '-mac-arm64.dmg']
}
const notes = '# Changelog\n\n## [Unreleased]\n\n- Pending only\n\n## [0.1.0] - 2026-12-02\n\n### Fixed\n- Corrected workspace.\n\n## [0.0.1] - 2026-12-01\n\n- Old notes\n'
const payload = Buffer.alloc(1_000_000, 0x5a)
const blockmap = () => gzipSync(JSON.stringify({ version: '2', files: [{ name: 'file', offset: 0, sizes: [payload.length], checksums: [Buffer.alloc(18, 1).toString('base64')] }] }))
function fixture(run: (dir: string, call: () => string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'idleproject-metadata-'))
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ version }))
    writeFileSync(join(dir, 'CHANGELOG.md'), notes)
    mkdirSync(join(dir, 'release-assets'))
    for (const [id, names] of Object.entries(platforms)) {
      for (const name of names) writeFileSync(join(dir, 'release-assets', name), name.endsWith('.blockmap') ? blockmap() : payload)
      writeFileSync(join(dir, 'release-assets', 'sbom-' + id + '.json'), JSON.stringify({ bomFormat: 'CycloneDX', metadata: { component: { version } }, components: [{ name: 'fixture' }] }))
    }
    run(dir, () => execFileSync(process.execPath, [script, 'finalize'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
describe('release metadata', () => {
  it('generates deterministic exact-version manifests and notes, normal feed for unsuffixed 0.x', () => fixture((dir, call) => {
    call()
    const path = (name: string) => join(dir, 'release-assets', name)
    const native = JSON.parse(readFileSync(path('latest.yml'), 'utf8'))
    expect(native.version).toBe(version)
    expect(native.files).toEqual([{ url: setup, size: payload.length, sha512: createHash('sha512').update(payload).digest('base64') }])
    expect(native.releaseNotes).toContain('Corrected workspace.')
    expect(native.releaseNotes).not.toContain('Pending only')
    expect(native.releaseNotes).not.toContain('Old notes')
    expect(existsSync(path('prerelease.yml'))).toBe(false)
    for (const id of Object.keys(platforms)) {
      const manifest = JSON.parse(readFileSync(path('update-stable-' + id + '.json'), 'utf8'))
      expect(manifest.version).toBe(version)
      expect(manifest.platform).toBe(id)
      expect(manifest.channel).toBe('stable')
      expect(manifest.assets.map((f: { name: string }) => f.name)).toEqual(platforms[id as keyof typeof platforms])
      expect(manifest.updateMode).toBe(id === 'win-x64' ? 'nsis-candidate' : 'manual')
    }
    const before = readFileSync(path('SHA256SUMS.txt'), 'utf8')
    expect(before).toContain('latest.yml')
    expect(before).toContain(setup + '.blockmap')
    expect(before).toContain('release-notes.txt')
    expect(before).toContain('release-notes.json')
    call()
    expect(readFileSync(path('SHA256SUMS.txt'), 'utf8')).toBe(before)
  }))
  it.each(['missing', 'malformed', 'wrong coverage'])('rejects %s NSIS blockmap before creating checksums', mode => fixture((dir, call) => {
    const path = join(dir, 'release-assets', setup + '.blockmap')
    if (mode === 'missing') rmSync(path)
    else if (mode === 'malformed') writeFileSync(path, 'not gzip')
    else writeFileSync(path, gzipSync(JSON.stringify({ version: '2', files: [{ name: 'file', offset: 0, sizes: [10], checksums: [Buffer.alloc(18).toString('base64')] }] })))
    expect(call).toThrow()
    expect(existsSync(join(dir, 'release-assets', 'SHA256SUMS.txt'))).toBe(false)
  }))
  it('rejects an unexpected architecture and unsafe notes', () => fixture((dir, call) => {
    const extra = join(dir, 'release-assets', prefix + '-mac-ia32.dmg')
    writeFileSync(extra, payload)
    expect(call).toThrow()
    rmSync(extra)
    writeFileSync(join(dir, 'CHANGELOG.md'), notes.replace('Corrected workspace.', '<script>alert(1)</script>'))
    expect(call).toThrow()
  }))
  it('rejects modified generated metadata instead of silently overwriting it', () => fixture((dir, call) => {
    call()
    writeFileSync(join(dir, 'release-assets', 'latest.yml'), '{}')
    expect(call).toThrow()
  }))
  it('isolates stable metadata from prerelease metadata', () => fixture((dir, call) => {
    const root = join(dir, 'release-assets')
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '0.1.2-beta.1' }))
    writeFileSync(join(dir, 'CHANGELOG.md'), notes.replace('## [0.1.0]', '## [0.1.2-beta.1]'))
    for (const [id, names] of Object.entries(platforms)) {
      for (const name of names) {
        const next = name.replace('0.1.0', '0.1.2-beta.1')
        writeFileSync(join(root, next), readFileSync(join(root, name)))
        rmSync(join(root, name))
      }
      writeFileSync(join(root, 'sbom-' + id + '.json'), JSON.stringify({ bomFormat: 'CycloneDX', metadata: { component: { version: '0.1.2-beta.1' } }, components: [{ name: 'fixture' }] }))
    }
    call()
    expect(existsSync(join(root, 'prerelease.yml'))).toBe(true)
    expect(existsSync(join(root, 'latest.yml'))).toBe(false)
    expect(JSON.parse(readFileSync(join(root, 'update-prerelease-win-x64.json'), 'utf8')).channel).toBe('prerelease')
  }))
  it('rejects a mismatched SBOM, and blocks invalid release dates and links', () => fixture((dir, call) => {
    const root = join(dir, 'release-assets')
    const bom = join(root, 'sbom-win-x64.json')
    const good = readFileSync(bom, 'utf8')
    writeFileSync(bom, good.replace('0.1.0', '9.9.9'))
    expect(call).toThrow()
    writeFileSync(bom, good)
    writeFileSync(join(dir, 'CHANGELOG.md'), notes.replace('2026-12-02', '2026-02-30'))
    expect(call).toThrow()
    writeFileSync(join(dir, 'CHANGELOG.md'), notes.replace('Corrected workspace.', '[link](https://example.com)'))
    expect(call).toThrow()
  }))

})
