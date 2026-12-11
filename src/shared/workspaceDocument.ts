import { isSafeId, isWebUrl, hasControlCharacters } from './security'
import { privacyMetadataUrl } from './privacyMetadata'
import { isLocale, type WorkspaceSnapshot } from './types'
import { parseSnapshot, snapshotFromImport, type GameListTab } from './workspace'
import { isShortcutCommand, parseShortcutChord } from './shortcuts'

export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024
const MAX_ITEMS = 4096
type Dict = Record<string, unknown>
const record = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v)
const name = (v: unknown): boolean => typeof v === 'string' && v.length > 0 && v.length <= 256 && !hasControlCharacters(v)
const bool = (v: unknown): boolean => typeof v === 'boolean'
const range = (v: unknown, min: number, max: number): boolean => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const oneOf = (v: unknown, values: string[]): boolean => typeof v === 'string' && values.includes(v)
const optional = (v: unknown, check: (x: unknown) => boolean): boolean => v === undefined || check(v)
const idList = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_ITEMS && v.every(isSafeId) && new Set(v).size === v.length

export class WorkspaceDocumentError extends Error {
  constructor(readonly code: 'invalid' | 'unsupported') {
    super(code === 'unsupported' ? 'Unsupported workspace version' : 'Invalid workspace document')
  }
}
function requireValid(value: unknown): asserts value {
  if (!value) throw new WorkspaceDocumentError('invalid')
}
function version(raw: unknown): asserts raw is Dict {
  requireValid(record(raw))
  if (typeof raw.version === 'number' && raw.version !== 1) throw new WorkspaceDocumentError('unsupported')
  requireValid(raw.version === 1)
}
function fraction(v: unknown): boolean {
  return v === null || (record(v) && range(v.x, 0, 1) && range(v.y, 0, 1) && range(v.w, 0.01, 1) && range(v.h, 0.01, 1))
}
function windowBounds(v: unknown): boolean {
  return v === null || (record(v) && range(v.x, -65536, 65536) && range(v.y, -65536, 65536) &&
    range(v.width, 1, 65536) && range(v.height, 1, 65536) && [v.x, v.y, v.width, v.height].every(Number.isInteger))
}
function shortcuts(v: unknown): boolean {
  return record(v) && Object.entries(v).every(([key, value]) => isShortcutCommand(key) &&
    parseShortcutChord(value) !== null && record(value) && typeof value.key === 'string' && value.key.length <= 64 && !hasControlCharacters(value.key))
}

/** Validate every record before using the existing canonical parser. No partial recovery from a malformed document. */
export function decodeWorkspace(raw: unknown, mode: 'disk' | 'import'): WorkspaceSnapshot {
  version(raw)
  requireValid(raw.kind === undefined && Array.isArray(raw.tabs) && raw.tabs.length <= MAX_ITEMS &&
    record(raw.accounts) && Object.keys(raw.accounts).length <= MAX_ITEMS)
  const tabs = new Map<string, Dict>()
  const seenIds = new Set<string>()
  for (const tab of raw.tabs) {
    requireValid(record(tab) && isSafeId(tab.id) && !seenIds.has(tab.id) && name(tab.name) &&
      isWebUrl(tab.baseUrl, true) && optional(tab.layout, v => oneOf(v, ['grid', 'single', 'columns', 'rows', 'free'])) &&
      idList(tab.accountOrder) && optional(tab.archived, bool) &&
      optional(tab.activeAccountId, v => v === null || (isSafeId(v) && (tab.accountOrder as string[]).includes(v))))
    seenIds.add(tab.id)
    tabs.set(tab.id, tab)
  }
  for (const [key, account] of Object.entries(raw.accounts)) {
    requireValid(record(account) && isSafeId(key) && key === account.id && isSafeId(account.tabId) &&
      name(account.name) && typeof account.color === 'string' && /^#[0-9a-f]{6}$/i.test(account.color) &&
      isWebUrl(account.url, true) && optional(account.homeUrl, v => isWebUrl(v, true)) &&
      optional(account.status, v => oneOf(v, ['closed', 'running'])) && optional(account.muted, bool) &&
      optional(account.zoomFactor, v => range(v, 0.5, 3)) && optional(account.poppedOut, bool) &&
      optional(account.lastActivityAt, v => v === null || range(v, 0, Number.MAX_SAFE_INTEGER)) && optional(account.freeBounds, fraction))
    const tab = tabs.get(account.tabId)
    if (tab) requireValid((tab.accountOrder as string[]).includes(key))
  }
  for (const [id, tab] of tabs) {
    for (const accountId of tab.accountOrder as string[]) {
      const account = raw.accounts[accountId]
      requireValid(Object.hasOwn(raw.accounts, accountId) && record(account) && account.tabId === id)
    }
  }
  requireValid(optional(raw.activeTabId, v => v === null || (isSafeId(v) && tabs.has(v))) &&
    optional(raw.locale, isLocale) && optional(raw.theme, v => oneOf(v, ['dark', 'light'])) &&
    optional(raw.windowBounds, windowBounds) && optional(raw.launchAtStartup, bool) &&
    optional(raw.blockSleepWhileRunning, bool) && optional(raw.shortcuts, shortcuts) &&
    optional(raw.lastRunningAccountIds, idList))
  const parsed = mode === 'import' ? snapshotFromImport(raw) : parseSnapshot(raw)
  // Older non-wipe tab deletion retained account records. Keep metadata and partitions,
  // but do not create invisible game views for detached accounts.
  for (const account of Object.values(parsed.accounts)) {
    if (!tabs.has(account.tabId)) {
      account.status = 'closed'
      account.poppedOut = false
    }
  }
  parsed.lastRunningAccountIds = parsed.lastRunningAccountIds.filter(id => {
    const account = parsed.accounts[id]
    return account && tabs.has(account.tabId)
  })
  if (mode === 'import') {
    parsed.launchAtStartup = false
    parsed.windowBounds = null
  }
  return parsed
}

export function decodeGameList(raw: unknown): GameListTab[] {
  version(raw)
  requireValid(raw.kind === 'game-list' && !Object.hasOwn(raw, 'accounts') &&
    Array.isArray(raw.tabs) && raw.tabs.length <= MAX_ITEMS)
  return raw.tabs.map(tab => {
    requireValid(record(tab) && name(tab.name) && isWebUrl(tab.baseUrl, true))
    return { name: tab.name as string, baseUrl: privacyMetadataUrl(tab.baseUrl) }
  })
}
