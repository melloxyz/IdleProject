import { createHash } from 'node:crypto'
import {
  extensionCompatible, extensionLimits, isExtensionResourcePath, parseExtensionJson,
  parseExtensionManifest, rejectExtension, type ExtensionManifest
} from '../../shared/extensions/manifest'

import { dashboardManifestCompatible,parseDynamicDashboard } from '../../shared/extensions/dynamicDashboard'

export type ExtensionPackageEntry = Readonly<{ path: string; bytes: Uint8Array }>
function decode(bytes: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
  catch { return rejectExtension('invalid-json') }
}

// Verify all bytes independently of compatibility so installed but incompatible
// packages can remain disabled and removable after a host version change.
export function inspectExtensionPackage(entries: readonly ExtensionPackageEntry[]): ExtensionManifest {
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > extensionLimits.files + 1) rejectExtension('limit')
  const inventory = new Map<string, Uint8Array>()
  let total = 0
  for (const entry of entries) {
    if (!entry || (entry.path !== 'manifest.json' && !isExtensionResourcePath(entry.path))) rejectExtension('invalid-path')
    if (inventory.has(entry.path)) rejectExtension('invalid-inventory')
    const max = entry.path === 'manifest.json' ? extensionLimits.manifestBytes : extensionLimits.resourceBytes
    if (!(entry.bytes instanceof Uint8Array) || !entry.bytes.length || entry.bytes.length > max) rejectExtension('limit')
    total += entry.bytes.length
    if (total > extensionLimits.packageBytes) rejectExtension('limit')
    inventory.set(entry.path, Uint8Array.from(entry.bytes))
  }
  const raw = inventory.get('manifest.json')
  if (!raw) rejectExtension('invalid-inventory')
  const manifest = parseExtensionManifest(decode(raw))
  if (inventory.size !== manifest.files.length + 1) rejectExtension('invalid-inventory')
  for (const file of manifest.files) {
    const bytes = inventory.get(file.path)
    if (!bytes) rejectExtension('invalid-inventory')
    if (bytes.length !== file.size || createHash('sha256').update(bytes).digest('hex') !== file.sha256) rejectExtension('integrity')
    parseExtensionJson(decode(bytes), extensionLimits.resourceBytes)
    if(file.path==='dashboard.json'&&(!dashboardManifestCompatible(manifest)||!parseDynamicDashboard(decode(bytes))))rejectExtension('invalid-manifest')
  }
  return manifest
}
export function validateExtensionPackage(entries: readonly ExtensionPackageEntry[], currentVersion: string): ExtensionManifest {
  const manifest = inspectExtensionPackage(entries)
  if (!extensionCompatible(manifest, currentVersion)) rejectExtension('incompatible')
  return manifest
}
