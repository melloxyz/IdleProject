import { isWebUrl } from '../security'

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const PUBLIC_SUFFIX = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/
const LOCAL_SUFFIXES = new Set(['localhost', 'local', 'internal', 'lan', 'home', 'test', 'invalid', 'example', 'onion'])

/** Syntactic policy only: DNS resolution, redirects and ownership are not verified here. */
export function catalogUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\//i.test(value) ||
      /\s/u.test(value) || /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(value) ||
      !isWebUrl(value)) return null
  const authority = value.slice(8).split(/[/?#]/, 1)[0]
  if (!/^[a-z0-9.-]+(?::443)?$/i.test(authority)) return null
  try {
    if (/[\p{Cc}\p{Cf}\p{Cs}]/u.test(decodeURIComponent(value))) return null
    const url = new URL(value)
    const labels = url.hostname.split('.')
    const suffix = labels[labels.length - 1]
    if (url.protocol !== 'https:' || url.port || labels.length < 2 ||
        url.hostname.length > 253 || !labels.every(label => HOST_LABEL.test(label)) ||
        !PUBLIC_SUFFIX.test(suffix) || LOCAL_SUFFIXES.has(suffix) || url.href.length > 2048) return null
    return url.href
  } catch {
    return null
  }
}
