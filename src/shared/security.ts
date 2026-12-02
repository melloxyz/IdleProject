import { normalizeUrl } from './urls'

const RESERVED_IDS = new Set([...Object.getOwnPropertyNames(Object.prototype).map(key => key.toLowerCase()), 'prototype'])

export function hasControlCharacters(value: string): boolean {
  return Array.from(value).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
}

export function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value) &&
    !RESERVED_IDS.has(value.toLowerCase())
}

export function isWebUrl(value: unknown, normalize = false): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 8192 ||
      (hasControlCharacters(value) || value.includes('\\'))) return false
  try {
    const parsed = new URL(normalize ? normalizeUrl(value) : value)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      Boolean(parsed.hostname) && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

/** No local/privileged documents; blank popup and embedded web document schemes are explicit exceptions. */
export function isGameNavigation(url: string, allowBlank: boolean, subframe = false): boolean {
  if (isWebUrl(url as unknown)) return true
  if (url === 'about:blank' && (allowBlank || subframe)) return true
  if (!subframe) return false
  return url === 'about:srcdoc' || url.startsWith('data:') || /^blob:https?:\/\//i.test(url)
}

/** The shell must be the owned WebContents AND its exact main-frame document. */
export function isTrustedShell(url: string, expected: string, mainFrame: boolean, owned: boolean): boolean {
  if (!mainFrame || !owned || !expected) return false
  try {
    const actual = new URL(url)
    const target = new URL(expected)
    actual.hash = ''
    target.hash = ''
    return actual.href === target.href
  } catch {
    return false
  }
}

export function allowsGamePermission(permission: string, origin: string, mainFrame: boolean): boolean {
  return mainFrame && isWebUrl(origin) && (permission === 'fullscreen' || permission === 'clipboard-sanitized-write')
}
