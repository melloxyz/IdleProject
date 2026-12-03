import type { GameCatalog } from './types'

export type CatalogFailure = 'network' | 'invalid' | 'stale' | 'storage' | 'offline'
export type CatalogSnapshot = {
  catalog: GameCatalog
  source: 'bundled' | 'cache' | 'remote'
  state: 'ready' | 'refreshing' | 'error'
  checkedAt: number | null
  error: CatalogFailure | null
}
export type CatalogRefreshMode = 'stale' | 'manual'
