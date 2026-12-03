import { createHash } from 'node:crypto'
import { lstat, open } from 'node:fs/promises'
import { constants } from 'node:fs'
import { extensionCompatible, extensionLimits, parseExtensionJson, type ExtensionManifest } from '../../shared/extensions/manifest'
import { inspectExtensionPackage } from './packageValidation'

export const PACKAGE_MAX_BYTES = 1_500_000
export const digestBytes = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
export function exactRecord(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k))) throw new Error('invalid-record')
  return value as Record<string, unknown>
}
export function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
}
// No extraction: a bounded regular file is read once from the opened handle.
export async function readRegularFile(path: string, max: number): Promise<Buffer> {
  const before = await lstat(path)
  if (!before.isFile() || before.isSymbolicLink() || before.size > max || before.size === 0) throw new Error('invalid-local-file')
  const file = await open(path, constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK))
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino || stat.size !== before.size) throw new Error('changed-local-file')
    const bytes = Buffer.alloc(stat.size + 1)
    let length = 0
    while (length < bytes.length) {
      const result = await file.read(bytes, length, bytes.length - length, length)
      if (!result.bytesRead) break
      length += result.bytesRead
    }
    const after = await file.stat()
    if (length !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) throw new Error('changed-local-file')
    return bytes.subarray(0, length)
  } finally { await file.close() }
}
export type LocalPackage = Readonly<{ manifest: ExtensionManifest; digest: string; text: string }>
export function inspectPackageText(text: string, currentVersion?: string): LocalPackage {
  const raw = exactRecord(parseExtensionJson(text, PACKAGE_MAX_BYTES), ['format', 'entries'])
  if (raw.format !== 1 || !Array.isArray(raw.entries) || raw.entries.length > extensionLimits.files + 1) throw new Error('invalid-package-format')
  let total = 0
  const entries = raw.entries.map(value => {
    const entry = exactRecord(value, ['path', 'base64'])
    if (typeof entry.path !== 'string' || typeof entry.base64 !== 'string' ||
        entry.base64.length > Math.ceil(extensionLimits.resourceBytes / 3) * 4) throw new Error('invalid-package-entry')
    const bytes = Buffer.from(entry.base64, 'base64')
    if (bytes.toString('base64') !== entry.base64) throw new Error('invalid-base64')
    total += bytes.length
    if (total > extensionLimits.packageBytes) throw new Error('package-limit')
    return { path: entry.path, bytes }
  })
  const manifest = inspectExtensionPackage(entries)
  if (currentVersion !== undefined && !extensionCompatible(manifest, currentVersion)) throw new Error('incompatible-package')
  return Object.freeze({ manifest, digest: digestBytes(Buffer.from(text)), text })
}
export async function inspectLocalPackage(path: string, currentVersion: string): Promise<LocalPackage> {
  return inspectPackageText(decodeUtf8(await readRegularFile(path, PACKAGE_MAX_BYTES)), currentVersion)
}
