import { normalizeUrl } from './urls'
import type { WorkspaceSnapshot } from './types'

// Recognizable credential keys only; arbitrary opaque secrets in names,
// paths or unrelated parameter values cannot be identified reliably.
const credentialKeys = new Set([
  'token','accesstoken','refreshtoken','idtoken','authtoken','sessiontoken',
  'sessionid','sid','password','passwd','pwd','secret','clientsecret',
  'apikey','authorization','bearer','oauthcode','code','codeverifier',
  'assertion','samlresponse','credential','credentials','jwt'
])
function strip(params: URLSearchParams): boolean {
  let changed = false
  for (const key of [...params.keys()]) {
    if (credentialKeys.has(key.toLowerCase().replace(/[^a-z0-9]/g, ''))) {
      params.delete(key); changed = true
    }
  }
  return changed
}

/** Project durable workspace metadata without mutating the running session. */
export function privacyWorkspaceSnapshot(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  return {
    ...snapshot,
    tabs: snapshot.tabs.map(tab => ({ ...tab, baseUrl: privacyMetadataUrl(tab.baseUrl) })),
    accounts: Object.fromEntries(Object.values(snapshot.accounts).map(account => [
      account.id, { ...account, url: privacyMetadataUrl(account.url), homeUrl: privacyMetadataUrl(account.homeUrl) }
    ]))
  }
}

/** Metadata projection only; never intercept or modify live game requests. */
export function privacyMetadataUrl(value: string): string {
  try {
    const url = new URL(normalizeUrl(value))
    let changed = strip(url.searchParams)
    if (url.username || url.password) { url.username = ''; url.password = ''; changed = true }
    const fragment = url.hash.slice(1)
    if (fragment) {
      const index = fragment.indexOf('?')
      const route = index >= 0 ? fragment.slice(0, index) : ''
      const params = new URLSearchParams(index >= 0 ? fragment.slice(index + 1) : fragment)
      if (strip(params)) {
        const rest = params.toString()
        url.hash = route + (route && rest ? '?' : '') + rest
        changed = true
      }
    }
    return changed ? url.href : value
  } catch { return '' }
}
