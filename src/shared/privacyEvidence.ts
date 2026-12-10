import type { SecurityCheck, SecurityEvidence } from './securityEvidence'

const privacyIds = Array.from({ length: 16 }, (_, i) => 'PRIV-' + String(i + 1).padStart(2, '0'))
const sinkIds = new Set(['workspace', 'diagnostics', 'stdout', 'stderr', 'support', 'export', 'ipc', 'egress'])
const maxBytes = 8 * 1024 * 1024

/** Synthetic fixture only. Never use this to collect or inspect real credentials. */
export function privacyRepresentations(marker: string): string[] {
  if (typeof marker !== 'string' || marker.length < 12 || marker.length > 256) return []
  const encoded = encodeURIComponent(marker)
  return [...new Set([marker, encoded, encoded.replace(/%[0-9A-F]{2}/g, s => s.toLowerCase()), JSON.stringify(marker).slice(1, -1), Buffer.from(marker).toString('base64'), Buffer.from(marker).toString('base64url')])]
}

export function scanPrivacyMarkers(sinks: readonly Readonly<{ id: string; content: string | Buffer }>[], markers: readonly string[]): SecurityEvidence {
  const valid = markers.length > 0 && markers.length <= 128 && new Set(markers).size === markers.length &&
    markers.every(marker => typeof marker === 'string' && marker.length >= 12 && marker.length <= 256)
  if (!valid || sinks.length === 0 || sinks.length > sinkIds.size || new Set(sinks.map(s => s.id)).size !== sinks.length ||
    sinks.some(s => !sinkIds.has(s.id) || !(typeof s.content === 'string' || Buffer.isBuffer(s.content)) || Buffer.byteLength(s.content) > maxBytes)) {
    return { ok: false, checks: [] }
  }
  let forms: string[]
  try { forms = markers.flatMap(privacyRepresentations) } catch { return { ok: false, checks: [] } }
  const checks: SecurityCheck[] = sinks.map(s => ({ id: s.id, status: forms.some(form => s.content.includes(form)) ? 'fail' : 'pass' }))
  return { ok: checks.every(c => c.status === 'pass'), checks }
}

/** All required checks must execute and succeed. No arbitrary values in the report. */
export function privacyEvidence(completed: readonly string[], interrupted?: Readonly<{ id: string; status: 'fail' | 'error' }>): SecurityEvidence {
  const seen = new Set(completed)
  const checks: SecurityCheck[] = privacyIds.map(id => ({ id, status: interrupted?.id === id ? interrupted.status : seen.has(id) ? 'pass' : 'not-run' }))
  const valid = seen.size === completed.length && completed.every(id => privacyIds.includes(id)) &&
    (!interrupted || privacyIds.includes(interrupted.id))
  return { ok: valid && checks.every(c => c.status === 'pass'), checks }
}
