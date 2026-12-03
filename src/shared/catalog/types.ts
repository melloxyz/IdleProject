import type { Locale } from '../types'

/** English is the mandatory fallback; translations remain optional. */
export type LocalizedText = { en: string } & Partial<Record<Locale, string>>
export type CatalogImage =
  | { kind: 'local'; key: 'placeholder' }
  | { kind: 'asset'; path: string; sha256: string }

export type CatalogReferral = { url: string; disclosure: LocalizedText }
export type CatalogEntry = {
  id: string
  name: string
  description: LocalizedText
  canonicalUrl: string
  categories: string[]
  tags: string[]
  enabled: boolean
  featuredOrder?: number
  reviewedAt: string
  sources: string[]
  image?: CatalogImage
  referral?: CatalogReferral
}
export type GameCatalog = { schemaVersion: 1; revision: number; entries: CatalogEntry[] }
export const CATALOG_SCHEMA_VERSION = 1
export const CATALOG_REMOTE_URL = 'https://raw.githubusercontent.com/melloxyz/IdleProject/main/catalog/games.json'
