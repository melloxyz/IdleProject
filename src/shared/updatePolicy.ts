import type { UpdateDisabledReason } from './updateStatus'

export type UpdateChannel = 'stable' | 'prerelease'
export type UpdateCandidate = {
  version: string; channel: UpdateChannel; installer: string; size: number
  sha512: string; sha256: string; notes: string; url: string
}
export const RELEASE_REPOSITORY = 'melloxyz/IdleProject'
const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null

function parse(value: unknown) {
  if (typeof value !== 'string' || value.length > 96) return null
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(value)
  if (!m || m[0] !== value || m[4]?.split('.').some(id => /^0\d+$/.test(id))) return null
  return { core: m.slice(1, 4).map(BigInt), pre: m[4]?.split('.') ?? [] }
}
export function updateChannel(version: string): UpdateChannel {
  const parsed = parse(version)
  if (!parsed) throw new Error('Invalid release version')
  return parsed.pre.length > 0 ? 'prerelease' : 'stable'
}
export function compareUpdateVersions(left: string, right: string): number {
  const a = parse(left), b = parse(right)
  if (!a || !b) throw new Error('Invalid release version')
  for (let i = 0; i < 3; i++) {
    if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1
  }
  if (!a.pre.length || !b.pre.length) return Number(!a.pre.length) - Number(!b.pre.length)
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i], y = b.pre[i]
    if (x === y) continue
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y)
    if (xn && yn) return BigInt(x) < BigInt(y) ? -1 : 1
    if (xn !== yn) return xn ? -1 : 1
    return x < y ? -1 : 1
  }
  return Math.sign(a.pre.length - b.pre.length)
}
export type SelectedRelease = { version: string; channel: UpdateChannel; tag: string; assets: unknown[] }
export function selectRelease(releases: unknown[], current: string): SelectedRelease | null {
  const acceptsPreview = updateChannel(current) === 'prerelease' || current === '0.1.1'
  let result: SelectedRelease | null = null
  const seen = new Set<string>()
  for (const value of releases) {
    const release = record(value)
    if (!release || release.draft !== false || typeof release.tag_name !== 'string' || !release.tag_name.startsWith('v')) continue
    const version = release.tag_name.slice(1)
    if (!parse(version) || compareUpdateVersions(version, current) <= 0) continue
    const channel = updateChannel(version)
    if (release.prerelease !== (channel === 'prerelease') || (channel === 'prerelease' && !acceptsPreview)) continue
    if (!Array.isArray(release.assets)) throw new Error('Invalid release assets')
    if (seen.has(version)) throw new Error('Duplicate release version')
    seen.add(version)
    if (!result || compareUpdateVersions(version, result.version) > 0) result = { version, channel, tag: release.tag_name, assets: release.assets }
  }
  return result
}
export function releaseAsset(release: SelectedRelease, name: string): { name: string; size: number; sha256: string; url: string } {
  const matches = release.assets.map(record).filter(a => a?.name === name)
  const asset = matches[0]
  const url = 'https://github.com/' + RELEASE_REPOSITORY + '/releases/download/' + release.tag + '/' + name
  if (matches.length !== 1 || !asset || asset.state !== 'uploaded' || asset.browser_download_url !== url ||
      typeof asset.size !== 'number' || !Number.isSafeInteger(asset.size) || asset.size <= 0 || typeof asset.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) throw new Error('Invalid release asset')
  return { name, size: asset.size, sha256: asset.digest.slice(7), url }
}
export function readUpdateCandidate(release: SelectedRelease, metadata: unknown, notes: string): UpdateCandidate {
  const doc = record(metadata)
  const installer = 'IdleProject-' + release.version + '-setup-x64.exe'
  const portable = 'IdleProject-' + release.version + '-portable-x64.exe'
  const blockmap = installer + '.blockmap'
  if (!doc || doc.schemaVersion !== 1 || doc.version !== release.version || doc.channel !== release.channel || doc.platform !== 'win-x64' || doc.updateMode !== 'nsis-candidate' || doc.notes !== 'release-notes.json' || !Array.isArray(doc.assets) || doc.assets.length !== 3) throw new Error('Invalid platform manifest')
  let selected: UpdateCandidate | undefined
  for (const [name, role] of [[installer, 'installer'], [portable, 'manual-package'], [blockmap, 'blockmap']]) {
    const remote = releaseAsset(release, name)
    const matches = doc.assets.map(record).filter(a => a?.name === name)
    const item = matches[0]
    if (matches.length !== 1 || !item || item.role !== role || item.sha256 !== remote.sha256 || item.size !== remote.size || typeof item.sha512 !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(item.sha512)) throw new Error('Invalid asset digest or role')
    if (name === installer) selected = { version: release.version, channel: release.channel, installer, size: remote.size, sha512: item.sha512, sha256: remote.sha256, notes: safeNotes(notes), url: 'https://github.com/' + RELEASE_REPOSITORY + '/releases/download/' + release.tag + '/' }
  }
  if (!selected || selected.size < 1_000_000) throw new Error('Invalid installer')
  return selected
}
export function safeNotes(value: unknown): string {
  if (typeof value !== 'string' || value.length > 20000 || /[<>&@[\]\x60\\\u202a-\u202e\u2066-\u2069]/u.test(value) || /(?:https?:\/\/|www\.)/i.test(value) ||
      [...value].some(c => (c.codePointAt(0)! < 32 && c !== '\n' && c !== '\r') || (c.codePointAt(0)! >= 127 && c.codePointAt(0)! <= 159))) throw new Error('Unsafe release notes')
  return value.trim()
}
export function validateNativeManifest(value: unknown, candidate: UpdateCandidate): boolean {
  const info = record(value)
  if (!info || info.version !== candidate.version || info.path !== candidate.installer || info.sha512 !== candidate.sha512 ||
      info.packages !== undefined || !Array.isArray(info.files) || info.files.length !== 1) return false
  const file = record(info.files[0])
  return !!file && file.url === candidate.installer && file.sha512 === candidate.sha512 && file.size === candidate.size && file.blockMapSize === undefined
}
export function updaterDisabledReason(options: { isPackaged: boolean; platform: string; arch: string; portable: boolean; verifying: boolean; configured: boolean }): UpdateDisabledReason | null {
  if (!options.isPackaged || options.verifying) return 'development'
  if (options.portable || options.platform !== 'win32' || options.arch !== 'x64') return 'manual-package'
  return options.configured ? null : 'not-configured'
}


// Manual discovery is independent of native publisher-signature approval.
export type ManualTarget = { platform: 'win-x64' | 'mac-x64' | 'mac-arm64' | 'linux-x64'; suffix: string }
export type ManualUpdateCandidate = { version: string; notes: string; artifact: string; url: string; setupUrl?: string }
export function manualArtifact(options: { platform: string; arch: string; portable: boolean }): ManualTarget | null {
  if (options.platform === 'win32' && options.arch === 'x64') return { platform: 'win-x64', suffix: options.portable ? '-portable-x64.exe' : '-setup-x64.exe' }
  if (options.portable) return null
  if (options.platform === 'darwin' && (options.arch === 'x64' || options.arch === 'arm64')) return { platform: options.arch === 'x64' ? 'mac-x64' : 'mac-arm64', suffix: '-mac-' + options.arch + '.dmg' }
  if (options.platform === 'linux' && options.arch === 'x64') return { platform: 'linux-x64', suffix: '-linux-x86_64.AppImage' }
  return null
}
export function readManualCandidate(release: SelectedRelease, metadata: unknown, notes: string, target: ManualTarget): ManualUpdateCandidate {
  const doc = record(metadata)
  const artifact = 'IdleProject-' + release.version + target.suffix
  if (!doc || doc.schemaVersion !== 1 || doc.version !== release.version || doc.channel !== release.channel ||
      doc.platform !== target.platform || doc.notes !== 'release-notes.json') throw new Error('Invalid manual platform manifest')
  if (target.platform === 'win-x64') {
    readUpdateCandidate(release, metadata, notes)
  } else {
    if (doc.updateMode !== 'manual' || !Array.isArray(doc.assets) || doc.assets.length !== 1) throw new Error('Invalid manual package inventory')
    const item = record(doc.assets[0])
    const remote = releaseAsset(release, artifact)
    if (!item || item.name !== artifact || item.role !== 'manual-package' || item.size !== remote.size ||
        item.sha256 !== remote.sha256 || typeof item.sha512 !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(item.sha512)) throw new Error('Invalid manual package digest')
  }
  const asset = releaseAsset(release, artifact)
  if (asset.size < 1_000_000) throw new Error('Invalid package size')
  return { version: release.version, notes: safeNotes(notes), artifact, url: 'https://github.com/' + RELEASE_REPOSITORY + '/releases/tag/' + release.tag,
    ...(target.platform === 'win-x64' && target.suffix === '-setup-x64.exe' ? { setupUrl: asset.url } : {}) }
}
