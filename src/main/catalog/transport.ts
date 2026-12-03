import { CATALOG_REMOTE_URL } from '@shared/catalog/types'
import { CATALOG_LIMITS } from '@shared/catalog/validation'
import { isCatalogAssetPath } from '@shared/catalog/assetPolicy'
import { IMAGE_LIMIT, safeEtag } from './disk'

export type CatalogResponse = {kind:'unchanged'} | {kind:'data';bytes:Buffer;etag:string|null}
const base = CATALOG_REMOTE_URL.slice(0, -'catalog/games.json'.length)
async function bounded(response: Response, limit: number): Promise<Buffer> {
  if (!response.ok || response.status !== 200 || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('Catalog response rejected')
  }
  const reader = response.body.getReader()
  const buffer = Buffer.alloc(limit)
  let offset = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) return buffer.subarray(0, offset)
      if (offset + part.value.byteLength > limit) throw new Error('Catalog response too large')
      buffer.set(part.value, offset)
      offset += part.value.byteLength
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
const options = (headers: Record<string,string>): RequestInit => ({
  redirect:'error', credentials:'omit', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(10_000), headers
})
export async function requestCatalog(etag: string|null, fetcher: typeof fetch = fetch): Promise<CatalogResponse> {
  const tag = safeEtag(etag)
  const response = await fetcher(CATALOG_REMOTE_URL, options(tag ? {'If-None-Match':tag} : {}))
  if (response.status === 304) {
    await response.body?.cancel().catch(() => undefined)
    return {kind:'unchanged'}
  }
  return {kind:'data', bytes:await bounded(response,CATALOG_LIMITS.bytes), etag:safeEtag(response.headers.get('etag'))}
}
export async function requestAsset(path: string, fetcher: typeof fetch = fetch): Promise<Buffer> {
  if (!isCatalogAssetPath(path)) throw new Error('Invalid catalog asset')
  const response = await fetcher(base + path, options({}))
  return bounded(response, IMAGE_LIMIT)
}
