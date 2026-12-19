import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WhatsNewStore, releaseNotesForVersion } from '../main/whatsNew'

const notes = 'Added:\n- Offline release notes.'
const roots: string[] = []
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'idleproject-whats-new-test-'))
  roots.push(root)
  return { root, store: new WhatsNewStore(root) }
}
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

describe('installed release notice', () => {
  it('records first install without showing a notice, then shows the next actual version until acknowledged', async () => {
    const { root, store } = await fixture()
    await store.initialize('0.4.37', false, notes)
    expect(store.pending).toBeNull()
    const upgraded = new WhatsNewStore(root)
    await upgraded.initialize('0.4.38', true, notes)
    expect(upgraded.pending).toEqual({ version: '0.4.38', notes })
    const interrupted = new WhatsNewStore(root)
    await interrupted.initialize('0.4.38', true, notes)
    expect(interrupted.pending?.version).toBe('0.4.38')
    expect(await interrupted.acknowledge()).toBe(true)
    expect(interrupted.pending).toBeNull()
    const reopened = new WhatsNewStore(root)
    await reopened.initialize('0.4.38', true, notes)
    expect(reopened.pending).toBeNull()
    const rollback = new WhatsNewStore(root)
    await rollback.initialize('0.4.37', true, notes)
    expect(rollback.pending).toBeNull()
    expect(await rollback.acknowledge()).toBe(false)
    expect(JSON.parse(await readFile(join(root, 'release-seen.json'), 'utf8'))).toEqual({ version: '0.4.38' })
  })
  it('shows neutral current release notes to an existing pre-marker workspace only once', async () => {
    const { root, store } = await fixture()
    await store.initialize('0.4.38', true, notes)
    expect(store.pending).toEqual({ version: '0.4.38', notes })
    await store.acknowledge()
    const reopened = new WhatsNewStore(root)
    await reopened.initialize('0.4.38', true, notes)
    expect(reopened.pending).toBeNull()
  })
  it('keeps the notice pending if acknowledgement fails and allows retry', async () => {
    const { root, store } = await fixture()
    await store.initialize('0.4.38', true, notes)
    const marker = join(root, 'release-seen.json')
    await mkdir(marker)
    expect(await store.acknowledge()).toBe(false)
    expect(store.pending?.version).toBe('0.4.38')
    await rm(marker, { recursive: true })
    expect(await store.acknowledge()).toBe(true)
    expect(store.pending).toBeNull()
  })
  it('does not present unsafe or missing notes, nor overwrite a malformed marker', async () => {
    const { root, store } = await fixture()
    await store.initialize('0.4.38', true, '<script>')
    expect(store.pending).toBeNull()
    await writeFile(join(root, 'release-seen.json'), '{"version":"bogus"}')
    const corrupt = new WhatsNewStore(root)
    await corrupt.initialize('0.4.39', true, notes)
    expect(corrupt.pending).toBeNull()
    expect(await readFile(join(root, 'release-seen.json'), 'utf8')).toBe('{"version":"bogus"}')
  })
  it('uses only matching bundled release notes, never Unreleased or another version', () => {
    const changelog = '# Changelog\n\n## [Unreleased]\n\n### Added\n- Future.\n\n## [0.4.38] - 2026-12-19\n\n### Added\n- Offline release notes.\n'
    expect(releaseNotesForVersion(changelog, '0.4.38')).toBe(notes)
    expect(releaseNotesForVersion(changelog, '0.4.39')).toBeNull()
    expect(releaseNotesForVersion(changelog.replace('Offline release notes.', '<script>'), '0.4.38')).toBeNull()
  })
})
