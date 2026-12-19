import { isSafeId } from './security'

export const MAX_CACHE_ACCOUNTS = 20
export const CACHE_REVIEW_TTL_MS = 120_000
export type CacheRow = { id: string; name: string; game: string; status: 'measured' | 'active' | 'busy' | 'unavailable'; bytes: number | null }
export type CacheReview = { token: string; rows: CacheRow[] }
export type CacheOutcome = { id: string; status: 'cleared' | 'skipped' | 'failed' | 'canceled'; before: number | null; after: number | null }
export type CacheRun = { status: 'finished'; results: CacheOutcome[] } | { status: 'stale' | 'busy' | 'canceled' }

export function cacheSelection(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_CACHE_ACCOUNTS) return null
  if (!input.every(isSafeId) || new Set(input).size !== input.length) return null
  return [...input]
}

export function cacheBytes(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

/** Positive means measured cache bytes decreased; this is not OS free disk space. */
export function cacheDelta(before: number | null, after: number | null): number | null {
  return before === null || after === null ? null : before - after
}

export function validCacheToken(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
}
