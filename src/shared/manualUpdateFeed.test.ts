import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { discoverManualUpdate } from '../main/updateFeed'
import { manualArtifact, RELEASE_REPOSITORY } from './updatePolicy'
// @ts-expect-error Standalone release generator used by the actual workflow.
import { buildMetadata } from '../../scripts/release-metadata.mjs'

const version = '0.1.1'
const prefix = 'IdleProject-' + version
const setup = prefix + '-setup-x64.exe'
const platforms = {
  'win-x64': [setup, prefix + '-portable-x64.exe', setup + '.blockmap'],
  'mac-x64': [prefix + '-mac-x64.dmg'],
  'mac-arm64': [prefix + '-mac-arm64.dmg'],
  'linux-x64': [prefix + '-linux-x86_64.AppImage']
}
const root = 'https://github.com/' + RELEASE_REPOSITORY + '/releases/download/v' + version + '/'
const hash = (b: Buffer, kind: 'sha256' | 'sha512') => createHash(kind).update(b).digest(kind === 'sha256' ? 'hex' : 'base64')
function feed(corrupt?: string) {
  const data = new Map(Object.values(platforms).flat().map(name => [name, Buffer.alloc(1_000_000, 19)]))
  const inventory = new Map([...data].map(([name, bytes]) => [name, { name, size: bytes.length, sha256: hash(bytes, 'sha256'), sha512: hash(bytes, 'sha512') }]))
  const metadata: Map<string, string> = buildMetadata(version, platforms, inventory, '# Changelog\n\n## [Unreleased]\n\n## [0.1.1] - 2026-12-03\n\n### Changed\n- First public prerelease.\n')
  for (const [name, bytes] of metadata) data.set(name, Buffer.from(bytes))
  const releases = [{ tag_name: 'v' + version, draft: false, prerelease: true, assets: [...data].map(([name, bytes]) => ({ name, state: 'uploaded', size: bytes.length, digest: 'sha256:' + hash(bytes, 'sha256'), browser_download_url: root + name })) }]
  const mock = vi.fn(async (url: URL) => {
    if (url.hostname === 'api.github.com') return new Response(JSON.stringify(releases))
    const name = url.href.slice(root.length)
    if (name === corrupt) return new Response('corrupt')
    const bytes = data.get(name)
    return bytes ? new Response(new Uint8Array(bytes)) : new Response(null, { status: 404 })
  })
  vi.stubGlobal('fetch', mock)
  return mock
}
afterEach(() => vi.unstubAllGlobals())
describe('generated release metadata compatibility', () => {
  it.each([
    ['win32', 'x64', false, setup],
    ['win32', 'x64', true, prefix + '-portable-x64.exe'],
    ['darwin', 'x64', false, prefix + '-mac-x64.dmg'],
    ['darwin', 'arm64', false, prefix + '-mac-arm64.dmg'],
    ['linux', 'x64', false, prefix + '-linux-x86_64.AppImage']
  ] as const)('reads actual generator metadata for %s %s portable=%s', async (platform, arch, portable, artifact) => {
    const fetch = feed()
    const target = manualArtifact({ platform, arch, portable })!
    await expect(discoverManualUpdate('0.1.0', target)).resolves.toMatchObject({ version, artifact, notes: 'Changed:\n- First public prerelease.', url: 'https://github.com/' + RELEASE_REPOSITORY + '/releases/tag/v' + version })
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(fetch.mock.calls.some(([url]) => /\.(exe|dmg|AppImage)$/.test(url.pathname))).toBe(false)
    await expect(discoverManualUpdate(version, target)).resolves.toBeNull()
  })
  it('fails closed on corrupted metadata and offline network', async () => {
    const target = manualArtifact({ platform: 'linux', arch: 'x64', portable: false })!
    feed('update-prerelease-linux-x64.json')
    await expect(discoverManualUpdate('0.1.0', target)).rejects.toThrow()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    await expect(discoverManualUpdate('0.1.0', target)).rejects.toThrow()
  })
})
