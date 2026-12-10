import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { RELEASE_REPOSITORY, readManualCandidate, readUpdateCandidate, releaseAsset, selectRelease, validateNativeManifest, type UpdateCandidate, type SelectedRelease, type ManualTarget, type ManualUpdateCandidate } from '@shared/updatePolicy'

const releaseApi = 'https://api.github.com/repos/' + RELEASE_REPOSITORY + '/releases'
const allowedHosts = new Set(['api.github.com', 'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'])
const maxMetadata = 256 * 1024
export async function readPublicBytes(url: string, limit: number, fetcher: typeof fetch = fetch): Promise<Buffer> {
  const signal = AbortSignal.timeout(20_000)
  let target = new URL(url)
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (target.protocol !== 'https:' || !allowedHosts.has(target.hostname) || target.username || target.password || target.port) throw new Error('Invalid update origin')
    const response = await fetcher(target, {
      redirect: 'manual', signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { 'User-Agent': 'IdleProject-Updater', Accept: target.hostname === 'api.github.com' ? 'application/vnd.github+json' : 'application/octet-stream' }
    })
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location')
      await response.body?.cancel()
      if (!location) throw new Error('Invalid update redirect')
      target = new URL(location, target)
      continue
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw new Error('Update feed unavailable')
    }
    if (Number(response.headers.get('content-length')) > limit) {
      await response.body.cancel()
      throw new Error('Update metadata exceeds limit')
    }
    const reader = response.body.getReader()
    const parts: Buffer[] = []
    let length = 0
    try {
      for (;;) {
        const result = await reader.read()
        if (result.done) break
        length += result.value.byteLength
        if (length > limit) throw new Error('Update metadata exceeds limit')
        parts.push(Buffer.from(result.value))
      }
      return Buffer.concat(parts, length)
    } finally { await reader.cancel().catch(() => undefined); reader.releaseLock() }
  }
  throw new Error('Too many update redirects')
}
async function readVerified(release: SelectedRelease, name: string): Promise<Buffer> {
  const asset = releaseAsset(release, name)
  if (asset.size > maxMetadata) throw new Error('Update metadata exceeds limit')
  const bytes = await readPublicBytes(asset.url, maxMetadata)
  if (bytes.length !== asset.size || createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw new Error('Update metadata digest mismatch')
  return bytes
}
async function discoverRelease(current: string): Promise<SelectedRelease | null> {
  const all: unknown[] = []
  for (let page = 1; page <= 10; page++) {
    const data: unknown = JSON.parse((await readPublicBytes(releaseApi + '?per_page=50&page=' + page, 2 * 1024 * 1024)).toString('utf8'))
    if (!Array.isArray(data) || data.length > 50) throw new Error('Invalid releases response')
    all.push(...data)
    if (data.length < 50) break
    if (page === 10) throw new Error('Release discovery exceeded page limit')
  }
  return selectRelease(all, current)
}
export async function discoverManualUpdate(current: string, target: ManualTarget): Promise<ManualUpdateCandidate | null> {
  const release = await discoverRelease(current)
  if (!release) return null
  const [metadata, notes] = await Promise.all([
    readVerified(release, 'update-' + release.channel + '-' + target.platform + '.json'),
    readVerified(release, 'release-notes.txt')
  ])
  return readManualCandidate(release, JSON.parse(metadata.toString('utf8')), notes.toString('utf8'), target)
}
export async function discoverUpdate(current: string): Promise<UpdateCandidate | null> {
  const release = await discoverRelease(current)
  if (!release) return null
  const nativeName = release.channel === 'stable' ? 'latest.yml' : 'prerelease.yml'
  const [metadata, notes, native] = await Promise.all([
    readVerified(release, 'update-' + release.channel + '-win-x64.json'),
    readVerified(release, 'release-notes.txt'),
    readVerified(release, nativeName)
  ])
  const candidate = readUpdateCandidate(release, JSON.parse(metadata.toString('utf8')), notes.toString('utf8'))
  if (!validateNativeManifest(JSON.parse(native.toString('utf8')), candidate)) throw new Error('Native manifest mismatch')
  return candidate
}
export async function verifyDownloadedInstaller(path: string, candidate: UpdateCandidate): Promise<void> {
  const file = await stat(path)
  if (basename(path) !== candidate.installer || !file.isFile() || file.size !== candidate.size) throw new Error('Unexpected update installer')
  const sha256 = createHash('sha256'), sha512 = createHash('sha512')
  for await (const chunk of createReadStream(path)) { sha256.update(chunk); sha512.update(chunk) }
  if (sha256.digest('hex') !== candidate.sha256 || sha512.digest('base64') !== candidate.sha512) throw new Error('Update installer digest mismatch')
}
