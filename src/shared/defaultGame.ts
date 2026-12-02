import { isWebUrl } from './security'

export const DEFAULT_GAME_URL = 'https://pokeidle.io/'

/** Optional local build configuration; never redirect a custom game or hide the actual destination. */
export function defaultGameUrl(configured?: unknown): string {
  if (!isWebUrl(configured)) return DEFAULT_GAME_URL
  const url = new URL(configured)
  if (url.origin !== 'https://pokeidle.io' || url.pathname !== '/' || url.hash) return DEFAULT_GAME_URL
  if ([...url.searchParams.keys()].some(key => key !== 'ref') || url.searchParams.getAll('ref').length > 1) return DEFAULT_GAME_URL
  return url.href
}
