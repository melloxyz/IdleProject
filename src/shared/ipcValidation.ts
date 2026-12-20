import type { NavCommand } from './ipc'
import type { WorkspaceAction } from './workspace'
import type { StageReport, WorkspaceSnapshot } from './types'
import { isLocale } from './types'
import { isShortcutCommand, parseShortcutChord } from './shortcuts'
import { hasControlCharacters, isSafeId, isWebUrl } from './security'

type RecordValue = Record<string, unknown>
const record = (v: unknown): v is RecordValue => typeof v === 'object' && v !== null &&
  !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null)
function shape(v: unknown, required: string[], optional: string[] = []): v is RecordValue {
  if (!record(v)) return false
  return required.every(k => Object.hasOwn(v, k)) &&
    Object.keys(v).every(k => required.includes(k) || optional.includes(k))
}
const text = (v: unknown): v is string => typeof v === 'string' && v.length <= 256 && !hasControlCharacters(v)
const bool = (v: unknown): v is boolean => typeof v === 'boolean'
const finite = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const color = (v: unknown): boolean => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
const oneOf = (v: unknown, options: string[]): boolean => typeof v === 'string' && options.includes(v)
const MAX_ITEMS = 4096
const MAX_COORD = 65536

function tabId(v: unknown, s: WorkspaceSnapshot): v is string {
  return isSafeId(v) && s.tabs.some(t => t.id === v)
}
export function validateAccountId(v: unknown, s: WorkspaceSnapshot): v is string {
  return isSafeId(v) && Object.hasOwn(s.accounts, v)
}
function ids(v: unknown, valid: (id: unknown) => boolean): boolean {
  return Array.isArray(v) && v.length <= MAX_ITEMS && new Set(v).size === v.length && v.every(valid)
}
function fraction(v: unknown): boolean {
  return shape(v, ['x', 'y', 'w', 'h']) && finite(v.x, 0, 1) && finite(v.y, 0, 1) &&
    finite(v.w, 0.01, 1) && finite(v.h, 0.01, 1)
}
function rect(v: unknown, integer = false): boolean {
  return shape(v, ['x', 'y', 'width', 'height']) && finite(v.x, -MAX_COORD, MAX_COORD) &&
    finite(v.y, -MAX_COORD, MAX_COORD) && finite(v.width, 0, MAX_COORD) &&
    finite(v.height, 0, MAX_COORD) && (!integer || [v.x, v.y, v.width, v.height].every(Number.isInteger))
}
function chord(v: unknown): boolean {
  return v === null || (shape(v, ['key', 'shift', 'alt']) && text(v.key) &&
    bool(v.shift) && bool(v.alt) && parseShortcutChord(v) !== null)
}

export function validateAction(v: unknown, s: WorkspaceSnapshot): v is WorkspaceAction {
  if (!record(v) || typeof v.type !== 'string') return false
  const fields = (...keys: string[]) => shape(v, ['type', ...keys])
  const account = () => validateAccountId(v.id, s)
  const tab = () => tabId(v.id, s)
  switch (v.type) {
    case 'tab/create': return fields('name', 'baseUrl') && text(v.name) && isWebUrl(v.baseUrl, true)
    case 'tab/rename': return fields('id', 'name') && tab() && text(v.name)
    case 'tab/reorder': return fields('orderedIds') && ids(v.orderedIds, id => tabId(id, s))
    case 'tab/close': case 'tab/reopen': case 'tab/activate': return fields('id') && tab()
    case 'tab/delete': return fields('id', 'wipeAccounts') && tab() && v.wipeAccounts === true
    case 'tab/layout': return fields('id', 'layout') && tab() && oneOf(v.layout, ['grid', 'single', 'columns', 'rows', 'free'])
    case 'account/create': return shape(v, ['type', 'tabId'], ['name', 'color', 'url']) && tabId(v.tabId, s) &&
      (v.name === undefined || text(v.name)) && (v.color === undefined || color(v.color)) &&
      (v.url === undefined || isWebUrl(v.url, true))
    case 'account/rename': return fields('id', 'name') && account() && text(v.name)
    case 'account/recolor': return fields('id', 'color') && account() && color(v.color)
    case 'account/reorder': return fields('tabId', 'orderedIds') && tabId(v.tabId, s) &&
      ids(v.orderedIds, id => validateAccountId(id, s) && s.accounts[id].tabId === v.tabId)
    case 'account/activate': case 'account/delete': return fields('id') && account()
    case 'account/setStatus': return fields('id', 'status') && account() && oneOf(v.status, ['running', 'closed'])
    case 'account/stopTab': return fields('tabId') && tabId(v.tabId, s)
    case 'account/stopFarm': case 'account/restoreLastSet': return fields()
    case 'account/setUrl': return fields('id', 'url') && account() && isWebUrl(v.url, true)
    case 'account/setMuted': return fields('id', 'muted') && account() && bool(v.muted)
    case 'account/setZoom': return fields('id', 'zoomFactor') && account() && finite(v.zoomFactor, -10, 10)
    case 'account/setFreeBounds': return fields('id', 'bounds') && account() && fraction(v.bounds)
    case 'account/setPoppedOut': return fields('id', 'poppedOut') && account() && bool(v.poppedOut)
    case 'prefs/locale': return fields('locale') && isLocale(v.locale)
    case 'prefs/theme': return fields('theme') && oneOf(v.theme, ['dark', 'light'])
    case 'prefs/launchAtStartup': case 'prefs/blockSleepWhileRunning': return fields('value') && bool(v.value)
    case 'prefs/shortcut': return fields('command', 'chord') && isShortcutCommand(v.command) && chord(v.chord)
    // Internal-only actions, or unknown actions, never cross the renderer boundary.
    default: return false
  }
}

export function validateNavigation(v: unknown, s: WorkspaceSnapshot): v is NavCommand {
  if (!record(v)) return false
  if (v.kind === 'reload-tab') return shape(v, ['kind', 'tabId']) && tabId(v.tabId, s)
  if (!validateAccountId(v.accountId, s)) return false
  if (v.kind === 'load') return shape(v, ['kind', 'accountId', 'url']) && isWebUrl(v.url, true)
  return shape(v, ['kind', 'accountId']) && oneOf(v.kind, ['back', 'forward', 'reload', 'home'])
}

export function validateStage(v: unknown): v is StageReport {
  if (!shape(v, ['stage', 'overlayOpen', 'chromeEditable', 'panels']) ||
      !rect(v.stage) || !bool(v.overlayOpen) || !bool(v.chromeEditable) ||
      !Array.isArray(v.panels) || v.panels.length > MAX_ITEMS) return false
  const seen = new Set<string>()
  for (const panel of v.panels) {
    if (!shape(panel, ['accountId', 'frame', 'marquee', 'contents']) ||
        !isSafeId(panel.accountId) || seen.has(panel.accountId) ||
        !rect(panel.frame, true) || !rect(panel.marquee, true) || !rect(panel.contents, true)) return false
    seen.add(panel.accountId)
  }
  return true
}

export function validateCommand(kind: 'window' | 'update', value: unknown): boolean {
  return oneOf(value, kind === 'window' ? ['min', 'max', 'close', 'isMaximized', 'quit'] : ['check', 'download', 'apply', 'later', 'retry', 'cancel', 'open-release', 'open-setup'])
}
