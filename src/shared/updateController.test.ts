import { describe, expect, it, vi } from 'vitest'
import { UpdateController, type UpdateTransport } from './updateController'
import { validateCommand } from './ipcValidation'
import { selectRelease, validateNativeManifest, updaterDisabledReason, type UpdateCandidate } from './updatePolicy'

const sha512 = Buffer.alloc(64, 7).toString('base64')
const sha256 = 'a'.repeat(64)
const candidate: UpdateCandidate = { version: '0.2.0', channel: 'stable', installer: 'IdleProject-0.2.0-setup-x64.exe', size: 1000000, sha512, sha256, notes: 'Fixed workspace.', url: 'https://github.com/melloxyz/IdleProject/releases/download/v0.2.0/' }
function fixture(overrides: Partial<UpdateTransport> = {}) {
  const transport = { check: vi.fn(async () => candidate), download: vi.fn(async (_c, progress) => progress(60)), prepare: vi.fn(async () => undefined), install: vi.fn(() => undefined), resume: vi.fn(), ...overrides } satisfies UpdateTransport
  return { transport, controller: new UpdateController(transport, () => undefined) }
}

describe('updater authorization', () => {
  it('requires explicit download and install and saves before installation', async () => {
    const { controller, transport } = fixture()
    await controller.command('apply')
    await controller.command('download')
    await controller.command('check')
    expect(controller.status.phase).toBe('available')
    expect(transport.download).not.toHaveBeenCalled()
    await controller.command('apply')
    expect(transport.install).not.toHaveBeenCalled()
    await controller.command('download')
    expect(controller.status.phase).toBe('ready')
    expect(transport.install).not.toHaveBeenCalled()
    await controller.command('later')
    expect(controller.status.phase).toBe('later')
    await controller.command('apply')
    expect(vi.mocked(transport.prepare).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(transport.install).mock.invocationCallOrder[0])
    expect(controller.status.phase).toBe('installing')
  })
  it('cancels an active download, rejects late success and permits a new explicit download', async () => {
    let finish!: () => void
    let signal!: AbortSignal
    const download = vi.fn<UpdateTransport['download']>().mockImplementationOnce((_c, progress, abort) => {
      signal = abort
      progress(15)
      return new Promise<void>(resolve => { finish = resolve })
    }).mockResolvedValueOnce(undefined)
    const { controller, transport } = fixture({ download })
    await controller.command('check')
    const pending = controller.command('download')
    expect(controller.status.phase).toBe('downloading')
    await controller.command('cancel')
    expect(signal.aborted).toBe(true)
    expect(controller.status.phase).toBe('cancelling')
    await controller.command('download')
    await controller.command('apply')
    expect(download).toHaveBeenCalledTimes(1)
    finish()
    await pending
    expect(controller.status.phase).toBe('available')
    expect(transport.install).not.toHaveBeenCalled()
    await controller.command('download')
    expect(controller.status.phase).toBe('ready')
    expect(download).toHaveBeenCalledTimes(2)
  })
  it('treats an aborted rejection as cancellation, not a download error', async () => {
    const { controller, transport } = fixture({ download: vi.fn((_c, _p, signal) => new Promise<void>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
    })) })
    await controller.command('check')
    const pending = controller.command('download')
    await controller.command('cancel')
    await pending
    expect(controller.status.phase).toBe('available')
    expect(transport.install).not.toHaveBeenCalled()
  })

  it('blocks duplicate operations and ignores checks while downloaded', async () => {
    let resolve!: (c: UpdateCandidate) => void
    const { controller, transport } = fixture({ check: vi.fn(() => new Promise<UpdateCandidate>(r => { resolve = r })) })
    const checking = controller.command('check')
    await controller.command('check')
    await controller.command('download')
    expect(transport.check).toHaveBeenCalledTimes(1)
    resolve(candidate)
    await checking
    await controller.command('download')
    await controller.command('check')
    expect(transport.check).toHaveBeenCalledTimes(1)
  })
  it('retry is explicit and a save failure never launches the installer', async () => {
    const { controller, transport } = fixture({ prepare: vi.fn().mockRejectedValueOnce(new Error('disk')).mockResolvedValueOnce(undefined) })
    await controller.command('check')
    await controller.command('download')
    await controller.command('apply')
    expect(controller.status).toMatchObject({ phase: 'error', retry: 'apply' })
    expect(transport.install).not.toHaveBeenCalled()
    expect(transport.resume).toHaveBeenCalled()
    await controller.command('retry')
    expect(transport.install).toHaveBeenCalledOnce()
  })
  it('reports bounded progress and retries failed downloads without auto-installing', async () => {
    const seen: string[] = []
    const { transport } = fixture({ download: vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(async (_c, progress) => { progress(Number.NaN); progress(200); progress(25) }) })
    const controller = new UpdateController(transport, s => seen.push(JSON.stringify(s)))
    await controller.command('check')
    await controller.command('download')
    expect(controller.status).toMatchObject({ phase: 'error', retry: 'download' })
    await controller.command('retry')
    expect(controller.status.phase).toBe('ready')
    expect(transport.install).not.toHaveBeenCalled()
    expect(seen.some(x => x.includes('"percent":100'))).toBe(true)
    expect(seen.some(x => x.includes('"percent":null'))).toBe(false)
  })
  it('recovers from a synchronous installer error and leaves no forced shutdown', async () => {
    const { controller, transport } = fixture({ install: vi.fn(() => { throw new Error('installer') }) })
    await controller.command('check')
    await controller.command('download')
    await controller.command('apply')
    expect(controller.status).toMatchObject({ phase: 'error', retry: 'apply' })
    expect(transport.resume).toHaveBeenCalledOnce()
  })
  it('disables unsupported distributions and disallows arbitrary IPC commands', () => {
    const base = { isPackaged: true, platform: 'win32', arch: 'x64', portable: false, verifying: false, configured: true }
    expect(updaterDisabledReason(base)).toBeNull()
    for (const override of [{ portable: true }, { platform: 'linux' }, { arch: 'arm64' }, { isPackaged: false }, { verifying: true }, { configured: false }]) expect(updaterDisabledReason({ ...base, ...override })).not.toBeNull()
    for (const command of ['check', 'download', 'apply', 'later', 'retry', 'cancel']) expect(validateCommand('update', command)).toBe(true)
    expect(validateCommand('update', { url: 'https://example.com' })).toBe(false)
  })
})
describe('release selection and manifest validation', () => {
  const release = (v: string, prerelease: boolean) => ({ tag_name: 'v' + v, draft: false, prerelease, assets: [] })
  it('keeps ordinary releases on the normal channel and allows preview users to graduate', () => {
    const releases = [release('1.0.0', false), release('0.3.0', true), release('0.2.0', false), release('0.0.1', false), { ...release('2.0.0', false), draft: true }]
    expect(selectRelease(releases, '0.1.2')?.version).toBe('1.0.0')
    expect(selectRelease(releases, '1.0.0')).toBeNull()
    expect(selectRelease([release('0.1.3-beta.1', true)], '0.1.2')).toBeNull()
    expect(selectRelease([release('0.1.2', false)], '0.1.2-beta.1')?.channel).toBe('stable')
    expect(selectRelease([release('0.1.2-beta.1', true), release('0.1.2', false)], '0.1.1')?.version).toBe('0.1.2')
    expect(selectRelease([release('0.2.0-rc.2', true), release('0.2.0-rc.10', true)], '0.1.2-beta.1')?.version).toBe('0.2.0-rc.10')
    expect(() => selectRelease([release('0.2.0', false), release('0.2.0', false)], '0.1.2')).toThrow('Duplicate release version')
    expect(selectRelease([release('0.1.3', true), release('0.1.4-beta.1', false)], '0.1.2')).toBeNull()
  })
  it('requires exact installer name, version, SHA512 and size; rejects alternate paths', () => {
    const info = { version: candidate.version, path: candidate.installer, sha512, files: [{ url: candidate.installer, sha512, size: candidate.size }] }
    expect(validateNativeManifest(info, candidate)).toBe(true)
    for (const bad of [{ ...info, version: '1.0.0' }, { ...info, files: [{ ...info.files[0], url: 'https://evil.invalid/file.exe' }] }, { ...info, files: [{ ...info.files[0], sha512: 'bad' }] }, { ...info, files: [...info.files, info.files[0]] }, { ...info, path: '../file.exe' }, { ...info, files: [{ ...info.files[0], size: 1 }] }]) expect(validateNativeManifest(bad, candidate)).toBe(false)
  })
})
