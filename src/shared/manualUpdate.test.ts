import { describe, expect, it, vi } from 'vitest'
import { ManualUpdateController } from './manualUpdateController'
import { manualArtifact, readManualCandidate, RELEASE_REPOSITORY, type SelectedRelease } from './updatePolicy'
import { updateActions } from './updateStatus'
import { validateCommand } from './ipcValidation'

const v = '0.1.1'
const sha256 = 'a'.repeat(64)
const sha512 = 'A'.repeat(86) + '=='
const page = 'https://github.com/' + RELEASE_REPOSITORY + '/releases/tag/v' + v
const setup = 'IdleProject-' + v + '-setup-x64.exe'
const portable = 'IdleProject-' + v + '-portable-x64.exe'
const make = (platform: string, names: string[]) => {
  const assets = names.map(name => ({ name, size: 1000000, sha256, sha512, role: name === setup ? 'installer' : name.endsWith('.blockmap') ? 'blockmap' : 'manual-package' }))
  const release: SelectedRelease = { version: v, tag: 'v' + v, channel: 'stable', assets: assets.map(a => ({ name: a.name, size: a.size, state: 'uploaded', digest: 'sha256:' + sha256, browser_download_url: 'https://github.com/' + RELEASE_REPOSITORY + '/releases/download/v' + v + '/' + a.name })) }
  const doc = { schemaVersion: 1, version: v, channel: release.channel, platform, updateMode: platform === 'win-x64' ? 'nsis-candidate' : 'manual', notes: 'release-notes.json', assets }
  return { release, doc }
}
describe('manual platform update', () => {
  it.each([
    ['win32', 'x64', false, 'win-x64', setup],
    ['win32', 'x64', true, 'win-x64', portable],
    ['darwin', 'x64', false, 'mac-x64', 'IdleProject-0.1.1-mac-x64.dmg'],
    ['darwin', 'arm64', false, 'mac-arm64', 'IdleProject-0.1.1-mac-arm64.dmg'],
    ['linux', 'x64', false, 'linux-x64', 'IdleProject-0.1.1-linux-x86_64.AppImage']
  ] as const)('validates %s %s portable=%s', (platform, arch, isPortable, id, name) => {
    const target = manualArtifact({ platform, arch, portable: isPortable })!
    expect(target.platform).toBe(id)
    const { release, doc } = make(id, id === 'win-x64' ? [setup, portable, setup + '.blockmap'] : [name])
    expect(readManualCandidate(release, doc, 'Notes.', target)).toEqual({ version: v, notes: 'Notes.', artifact: name, url: page, ...(name === setup ? { setupUrl: 'https://github.com/' + RELEASE_REPOSITORY + '/releases/download/v' + v + '/' + name } : {}) })
    expect(() => readManualCandidate(release, { ...doc, assets: doc.assets.map(a => ({ ...a, sha256: 'b'.repeat(64) })) }, 'Notes.', target)).toThrow()
  })
  it('rejects unsupported platforms and cross-platform manifests', () => {
    expect(manualArtifact({ platform: 'linux', arch: 'arm64', portable: false })).toBeNull()
    const { release, doc } = make('mac-x64', ['IdleProject-0.1.1-mac-x64.dmg'])
    expect(() => readManualCandidate(release, doc, 'Notes.', manualArtifact({ platform: 'darwin', arch: 'arm64', portable: false })!)).toThrow()
  })
  it('opens only explicitly selected validated release and never installs', async () => {
    const check = vi.fn(async () => ({ version: v, notes: 'Notes.', artifact: setup, url: page }))
    const open = vi.fn(async () => {})
    const controller = new ManualUpdateController(check, open, vi.fn())
    await controller.command('open-release')
    expect(open).not.toHaveBeenCalled()
    await controller.command('check')
    expect(controller.status).toMatchObject({ phase: 'manual-available', version: v, artifact: setup })
    expect(updateActions(controller.status)).toEqual(['open-release', 'check'])
    expect(validateCommand('update', 'open-release')).toBe(true)
    await controller.command('apply')
    await controller.command('download')
    expect(open).not.toHaveBeenCalled()
    await controller.command('open-release')
    expect(open).toHaveBeenCalledExactlyOnceWith(page)
  })
  it('offers direct official Setup download only for a verified installed Windows candidate', async () => {
    const target = manualArtifact({ platform: 'win32', arch: 'x64', portable: false })!
    const { release, doc } = make('win-x64', [setup, portable, setup + '.blockmap'])
    const candidate = readManualCandidate(release, doc, 'Notes.', target)
    const expected = 'https://github.com/' + RELEASE_REPOSITORY + '/releases/download/v' + v + '/' + setup
    expect(candidate.setupUrl).toBe(expected)
    const browser = vi.fn(async () => {})
    const controller = new ManualUpdateController(async () => candidate, browser, vi.fn())
    await controller.command('open-setup')
    expect(browser).not.toHaveBeenCalled()
    await controller.command('check')
    expect(updateActions(controller.status)).toEqual(['open-setup', 'open-release', 'check'])
    expect(validateCommand('update', 'open-setup')).toBe(true)
    await controller.command('open-setup')
    expect(browser).toHaveBeenCalledExactlyOnceWith(expected)
    expect(readManualCandidate(release, doc, 'Notes.', manualArtifact({ platform: 'win32', arch: 'x64', portable: true })!).setupUrl).toBeUndefined()
    const tampered = { ...release, assets: release.assets.map(asset => ({ ...(asset as object), browser_download_url: 'https://evil.invalid/setup.exe' })) }
    expect(() => readManualCandidate(tampered, doc, 'Notes.', target)).toThrow()
  })
  it('does not open stale results after failed refresh; retry recovers', async () => {
    const check = vi.fn().mockResolvedValueOnce({ version: v, notes: 'Notes.', artifact: setup, url: page }).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null)
    const open = vi.fn(async () => {})
    const controller = new ManualUpdateController(check, open, vi.fn())
    await controller.command('check')
    await controller.command('check')
    expect(controller.status).toEqual({ phase: 'error', retry: 'check' })
    await controller.command('open-release')
    expect(open).not.toHaveBeenCalled()
    await controller.command('retry')
    expect(controller.status.phase).toBe('current')
  })
})
