import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const script = resolve('scripts/release-version.mjs')
const changelog = '# Changelog\n\n## [Unreleased]\n\n### Fixed\n- Corrected build.\n\n## [0.1.0] - 2026-12-02\n\nInitial baseline.\n'
function fixture(run: (cwd: string, call: (...args: string[]) => string) => void, notes = changelog) {
  const cwd = mkdtempSync(join(tmpdir(), 'idleproject-version-'))
  try {
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'idleproject', version: '0.1.0' }, null, 2) + '\n')
    writeFileSync(join(cwd, 'CHANGELOG.md'), notes)
    run(cwd, (...args) => execFileSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim())
  } finally { rmSync(cwd, { recursive: true, force: true }) }
}
describe('release preparation', () => {
  it('moves pending notes to an explicit higher version without tagging or publishing', () => fixture((cwd, call) => {
    call('prepare', '0.1.1')
    expect(JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')).version).toBe('0.1.1')
    const notes = readFileSync(join(cwd, 'CHANGELOG.md'), 'utf8')
    expect(notes).toMatch(/## \[Unreleased\]\n\n## \[0\.1\.1\] - \d{4}-\d{2}-\d{2}\n\n### Fixed/)
    expect(notes).toContain('## [0.1.0]')
    expect(call('check', '0.1.0')).toContain('0.1.1')
  }))
  it.each(['0.1.0', '0.0.9', '0.1.0-rc.1', '01.2.0', '1.0.0+build', '1.0.0-01'])('rejects %s without changing files', version => fixture((cwd, call) => {
    const pkg = readFileSync(join(cwd, 'package.json'), 'utf8')
    expect(() => call('prepare', version)).toThrow()
    expect(readFileSync(join(cwd, 'package.json'), 'utf8')).toBe(pkg)
    expect(readFileSync(join(cwd, 'CHANGELOG.md'), 'utf8')).toBe(changelog)
  }))
  it('rejects empty pending notes', () => fixture((_cwd, call) => {
    expect(() => call('prepare', '0.2.0')).toThrow()
  }, changelog.replace('### Fixed\n- Corrected build.\n\n', '')))
  it('rejects a version/changelog mismatch or a downgrade in CI', () => fixture((cwd, call) => {
    expect(() => call('check', '0.2.0')).toThrow()
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version: '0.2.0' }))
    expect(() => call('check', '0.1.0')).toThrow()
  }))
  it('accepts ordinary CI-only changes without a version increment', () => fixture((_cwd, call) => {
    expect(call('check', '0.1.0')).toContain('0.1.0')
  }))
  it('compares prerelease identifiers numerically and rejects a downgrade', () => fixture((cwd, call) => {
    call('prepare', '0.2.0-rc.10')
    expect(call('check', '0.2.0-rc.2')).toContain('0.2.0-rc.10')
    expect(() => call('check', '0.2.0-rc.11')).toThrow()
    expect(() => call('check', '0.2.0')).toThrow()
    expect(readFileSync(join(cwd, 'CHANGELOG.md'), 'utf8')).toContain('0.2.0-rc.10')
  }))
})
