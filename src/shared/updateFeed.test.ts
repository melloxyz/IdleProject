import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { discoverUpdate, readPublicBytes, verifyDownloadedInstaller } from '../main/updateFeed'
import { RELEASE_REPOSITORY, type UpdateCandidate } from './updatePolicy'

const version = '0.2.0'
const root = 'https://github.com/' + RELEASE_REPOSITORY + '/releases/download/v' + version + '/'
const installer = 'IdleProject-' + version + '-setup-x64.exe'
const data = Buffer.alloc(1_000_000, 17)
const digest = (bytes: Buffer, type: 'sha256' | 'sha512' = 'sha256') => createHash(type).update(bytes).digest(type === 'sha256' ? 'hex' : 'base64')
const entries = [
  { name: installer, role: 'installer', bytes: data },
  { name: 'IdleProject-' + version + '-portable-x64.exe', role: 'manual-package', bytes: Buffer.alloc(16, 2) },
  { name: installer + '.blockmap', role: 'blockmap', bytes: Buffer.alloc(16, 3) }
]
function feed(overrides: { notes?: string; native?: object; metadata?: object; omit?: string; corrupt?: string } = {}) {
  const assets = entries.map(({ name, role, bytes }) => ({ name, role, size: bytes.length, sha256: digest(bytes), sha512: digest(bytes, 'sha512') }))
  const native = { version, path: installer, sha512: assets[0].sha512, files: [{ url: installer, size: data.length, sha512: assets[0].sha512 }], ...overrides.native }
  const metadata = { schemaVersion: 1, version, channel: 'prerelease', platform: 'win-x64', updateMode: 'nsis-candidate', notes: 'release-notes.json', assets, ...overrides.metadata }
  const payloads = new Map(entries.map(({ name, bytes }) => [name, bytes]))
  payloads.set('update-prerelease-win-x64.json', Buffer.from(JSON.stringify(metadata)))
  payloads.set('prerelease.yml', Buffer.from(JSON.stringify(native)))
  payloads.set('release-notes.txt', Buffer.from(overrides.notes ?? 'Fixed workspace.'))
  const releases = [{ tag_name: 'v' + version, draft: false, prerelease: true, assets: [...payloads].filter(([name]) => name !== overrides.omit).map(([name, bytes]) => ({ name, size: bytes.length, state: 'uploaded', digest: 'sha256:' + digest(bytes), browser_download_url: root + name })) }]
  const mock = vi.fn(async (url: URL) => {
    if (url.hostname === 'api.github.com') return new Response(JSON.stringify(releases))
    const name = url.href.slice(root.length)
    if (name === overrides.corrupt) return new Response('tampered')
    const bytes = payloads.get(name)
    return bytes ? new Response(new Uint8Array(bytes)) : new Response(null, { status: 404 })
  })
  vi.stubGlobal('fetch', mock)
  return mock
}
afterEach(() => vi.unstubAllGlobals())
describe('update feed', () => {
  it('selects and validates exact metadata without downloading executable', async () => {
    const fetch = feed()
    const candidate = await discoverUpdate('0.1.0')
    expect(candidate).toMatchObject({ version, channel: 'prerelease', installer, size: data.length, sha256: digest(data), sha512: digest(data, 'sha512'), notes: 'Fixed workspace.' })
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(fetch.mock.calls.some(([url]) => url.href.endsWith('.exe'))).toBe(false)
  })
  it.each([
    { omit: 'prerelease.yml' },
    { corrupt: 'release-notes.txt' },
    { notes: '<img src=x>' },
    { metadata: { platform: 'mac-x64' } },
    { native: { path: '../evil.exe' } },
    { native: { packages: { x64: {} } } }
  ])('rejects mismatched or malformed metadata %j', async bad => {
    feed(bad)
    await expect(discoverUpdate('0.1.0')).rejects.toThrow()
  })
  it('rejects HTTP and redirects to foreign hosts before fetching them', async () => {
    const mock = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://evil.invalid/a' } }))
    vi.stubGlobal('fetch', mock)
    await expect(readPublicBytes('http://github.com/a', 10)).rejects.toThrow()
    expect(mock).not.toHaveBeenCalled()
    await expect(readPublicBytes('https://github.com/a', 10)).rejects.toThrow()
    expect(mock).toHaveBeenCalledTimes(1)
  })
  it('bounds streamed bytes and handles offline failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('123456')))
    await expect(readPublicBytes('https://github.com/a', 5)).rejects.toThrow()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    await expect(discoverUpdate('0.1.0')).rejects.toThrow()
  })
  it('checks installer filename, size and both hashes before allowing use', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'idle-update-fixture-'))
    try {
      const path = join(dir, installer)
      const candidate: UpdateCandidate = { version, channel: 'prerelease', installer, size: data.length, sha256: digest(data), sha512: digest(data, 'sha512'), notes: '', url: root }
      await writeFile(path, data)
      await expect(verifyDownloadedInstaller(path, candidate)).resolves.toBeUndefined()
      await expect(verifyDownloadedInstaller(path, { ...candidate, sha512: 'bad' })).rejects.toThrow()
      await writeFile(path, Buffer.alloc(data.length, 18))
      await expect(verifyDownloadedInstaller(path, candidate)).rejects.toThrow()
    } finally { await rm(dir, { recursive: true, force: true }) }
  })
})
