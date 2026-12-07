import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const script = resolve('scripts/release-version.mjs')
const unsafe = ['Help & Support', '<b>markup</b>', 'https://example.invalid', '@mention', 'hidden\u202e text']
const notes = (pending: string, current: string) => '# Changelog\n\n## [Unreleased]\n\n### Added\n- '+pending+'\n\n## [0.4.26] - 2026-12-06\n\n### Added\n- '+current+'\n'
function fixture(changelog: string, run: (cwd: string, call: (...args: string[]) => string) => void) {
  const cwd = mkdtempSync(join(tmpdir(), 'idleproject-notes-preflight-'))
  try {
    writeFileSync(join(cwd,'package.json'), JSON.stringify({version:'0.4.26'},null,2)+'\n')
    writeFileSync(join(cwd,'CHANGELOG.md'), changelog)
    run(cwd, (...args) => execFileSync(process.execPath, [script,...args], {cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim())
  } finally { rmSync(cwd,{recursive:true,force:true}) }
}
describe('release notes preflight regression', () => {
  it.each(unsafe)('rejects unsafe current notes during CI check: %s', value => fixture(notes('Safe next',value), (_cwd,call) => {
    expect(()=>call('check','0.4.25')).toThrow('Unsafe release notes')
  }))
  it.each(unsafe)('rejects unsafe proposed notes before writing either file: %s', value => fixture(notes(value,'Safe current'), (cwd,call) => {
    const pkg=readFileSync(join(cwd,'package.json'),'utf8')
    const original=readFileSync(join(cwd,'CHANGELOG.md'),'utf8')
    expect(()=>call('prepare','0.4.27')).toThrow('Unsafe release notes')
    expect(readFileSync(join(cwd,'package.json'),'utf8')).toBe(pkg)
    expect(readFileSync(join(cwd,'CHANGELOG.md'),'utf8')).toBe(original)
  }))
  it('permits recovery with safe next notes while preserving rejected historical notes verbatim', () => fixture(notes('Help and Support','Help & Support'), (cwd,call) => {
    const before=readFileSync(join(cwd,'CHANGELOG.md'),'utf8').split('## [0.4.26]')[1]
    expect(call('prepare','0.4.27')).toContain('Prepared 0.4.27')
    expect(call('check','0.4.26')).toContain('0.4.27')
    expect(readFileSync(join(cwd,'CHANGELOG.md'),'utf8').split('## [0.4.26]')[1]).toBe(before)
  }))
  it('rejects invalid calendar dates in current release notes', () => fixture(notes('Safe next','Safe current').replace('2026-12-06','2026-02-30'), (_cwd,call) => {
    expect(()=>call('check')).toThrow('Invalid release date')
  }))
})
