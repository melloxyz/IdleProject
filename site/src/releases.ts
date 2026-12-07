import { repository } from './site'

const api = 'https://api.github.com/repos/melloxyz/IdleProject/releases/latest'
export const packageSuffixes = [
  ['setup-x64.exe', 'portable-x64.exe'],
  ['mac-arm64.dmg', 'mac-x64.dmg'],
  ['linux-x86_64.AppImage'],
] as const

type Asset = { url: string; size: number | null }
export type PublicRelease = {
  tag: string
  url: string
  packages: (Asset | null)[][]
}

export async function loadPublicRelease(signal: AbortSignal): Promise<PublicRelease> {
  const response = await fetch(api, {
    headers: { Accept: 'application/vnd.github+json' },
    signal,
  })
  if (!response.ok) throw new Error(`GitHub HTTP ${response.status}`)

  const release = await response.json()
  const tag = release?.tag_name
  if (release?.draft !== false || release?.prerelease !== false ||
      typeof tag !== 'string' || !/^v\d+\.\d+\.\d+$/.test(tag) ||
      !Array.isArray(release.assets)) {
    throw new Error('Invalid public release')
  }

  const packages = packageSuffixes.map(group => group.map(suffix => {
    const name = `IdleProject-${tag.slice(1)}-${suffix}`
    const url = `${repository}/releases/download/${tag}/${name}`
    const asset = release.assets.find((item: unknown) =>
      item && typeof item === 'object' && 'name' in item && item.name === name &&
      'browser_download_url' in item && item.browser_download_url === url &&
      'state' in item && item.state === 'uploaded',
    )
    return asset ? { url, size: Number.isSafeInteger(asset.size) && asset.size > 0 ? asset.size : null } : null
  }))

  return { tag, url: `${repository}/releases/tag/${tag}`, packages }
}
