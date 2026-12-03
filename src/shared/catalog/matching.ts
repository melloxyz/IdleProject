import type { GameTab } from '../types'
import type { CatalogEntry } from './types'
import { catalogUrl } from './urls'

export type CatalogTabMatches = { visible: string[]; archived: string[] }

/** Read-only exact matching. Never merges, creates, reopens, or modifies a workspace. */
export function matchCatalogTabs(entry: CatalogEntry, tabs: readonly Pick<GameTab, 'id' | 'baseUrl' | 'archived'>[]): CatalogTabMatches {
  const result: CatalogTabMatches = { visible: [], archived: [] }
  const target = catalogUrl(entry.canonicalUrl)
  if (target === null) return result
  for (const tab of tabs) {
    if (catalogUrl(tab.baseUrl) === target) (tab.archived ? result.archived : result.visible).push(tab.id)
  }
  return result
}
