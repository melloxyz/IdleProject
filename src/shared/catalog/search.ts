import type { Locale } from '../types'
import type { CatalogEntry, GameCatalog, LocalizedText } from './types'

export function localizedText(text: LocalizedText, locale: Locale): string {
  return text[locale] ?? text.en
}
const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const compareId = (a: CatalogEntry, b: CatalogEntry): number => a.id < b.id ? -1 : a.id > b.id ? 1 : 0
/** All search tokens must occur; featured order followed by stable ID, independent of host locale. */
export function searchCatalog(catalog: GameCatalog, locale: Locale, query = '', category?: string): CatalogEntry[] {
  if (query.length > 256) return []
  const tokens = fold(query).trim().split(/\s+/u).filter(Boolean)
  return catalog.entries.filter(entry => {
    if (!entry.enabled || (category !== undefined && !entry.categories.includes(category))) return false
    if (!tokens.length) return true
    const searchable = fold([entry.name, localizedText(entry.description, locale), ...entry.tags].join(' '))
    return tokens.every(token => searchable.includes(token))
  }).sort((a, b) =>
    (a.partner ? Number.MAX_SAFE_INTEGER : a.featuredOrder ?? Number.MAX_SAFE_INTEGER) - (b.partner ? Number.MAX_SAFE_INTEGER : b.featuredOrder ?? Number.MAX_SAFE_INTEGER) || compareId(a, b))
}
