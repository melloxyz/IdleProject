import type { CatalogEntry } from './types'

export type CoverTheme = 'pokemon' | 'tibia' | 'strategy' | 'simulation' | 'rpg' | 'idle' | 'generic'

/** Prefer specific franchises over general gameplay tags; never use arbitrary CSS from the catalog. */
export function coverTheme(entry: Pick<CatalogEntry,'categories'|'tags'>): CoverTheme {
  const keys = new Set([...entry.categories,...entry.tags])
  if (keys.has('pokemon')) return 'pokemon'
  if (keys.has('tibia')) return 'tibia'
  if (keys.has('strategy')) return 'strategy'
  if (keys.has('simulation')) return 'simulation'
  if (keys.has('rpg') || keys.has('mmorpg') || keys.has('idle-rpg')) return 'rpg'
  if (keys.has('idle') || keys.has('incremental')) return 'idle'
  return 'generic'
}
