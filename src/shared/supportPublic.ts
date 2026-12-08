import { REPORT_LIMITS, serializeSupportReport, type SupportReport } from './supportBundle'
import { validateSupportExportRequest, validateSupportReviewRequest, type SupportReviewRequest, type SupportPreview } from './supportReview'

export type PublicPreview = Omit<SupportPreview,'format'> & { format:'markdown'; destination:string }
export type PublicHandoffResult = 'opened'|'copy-failed'|'copied-open-failed'|'copied-cancelled'|'invalid'|'stale'|'busy'
export type PublicHandoffRequest = { id: string; acknowledged: true }
export type PublicReviewRequest = Omit<SupportReviewRequest, 'format'> & { purpose: 'public' }

export function validatePublicReviewRequest(value: unknown): PublicReviewRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return null
  const raw = value as Record<string, unknown>
  if (!Object.keys(raw).every(key => ['purpose','draft','selection','context'].includes(key)) || !Object.hasOwn(raw, 'purpose') || raw.purpose !== 'public') return null
  const validated = validateSupportReviewRequest({draft: raw.draft, selection: raw.selection, context: raw.context, format: 'text'})
  if (!validated) return null
  return {purpose:'public',draft:validated.draft,selection:validated.selection,...(validated.context?{context:validated.context}:{})}
}
export const PUBLIC_ISSUE_CHOOSER = 'https://github.com/melloxyz/IdleProject/issues/new/choose'
const FORM_BASE = 'https://github.com/melloxyz/IdleProject/issues/new?template='

/** No user content or caller-supplied URL enters the browser destination. */
export function publicIssueDestination(kind: unknown): string | null {
  switch (kind) {
    case 'bug': return FORM_BASE + 'bug-report.yml'
    case 'suggestion': return FORM_BASE + 'feature-request.yml'
    case 'other': return FORM_BASE + 'other-feedback.yml'
    default: return null
  }
}

export function validatePublicHandoffRequest(value: unknown): PublicHandoffRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return null
  const raw = value as Record<string, unknown>
  if (Object.keys(raw).length !== 2 || !Object.hasOwn(raw, 'id') || !Object.hasOwn(raw, 'acknowledged') || raw.acknowledged !== true) return null
  const valid = validateSupportExportRequest({ id: raw.id, action: 'copy' })
  return valid ? { id: valid.id, acknowledged: true } : null
}

/** Literal indented Markdown blocks: no user text becomes active markup.
 * Normalize all recognized line separators before indenting every line.
 * Static headings, never user-controlled fence delimiters or HTML. */
function literalSection(heading: string, value: string): string {
  return '## ' + heading + '\n\n' + value.replace(/\r\n?|\u2028|\u2029/g, '\n').split('\n').map(line => '    ' + line).join('\n')
}

/** Main builds this from the closed F3 projection; enforce its validation again.
 * Exact reviewed bytes are copied; no silent truncation or URL encoding of content. */
export function serializePublicReport(value: unknown): string | null {
  const canonical = serializeSupportReport(value, 'json')
  if (canonical === null) return null
  const report = JSON.parse(canonical) as SupportReport
  const sections = [
    '# IdleProject support report (v1)',
    literalSection('Category', report.kind),
    literalSection('Summary', report.summary),
    literalSection('Description', report.description),
    ...(report.expected ? [literalSection('Expected behavior', report.expected)] : []),
    ...(report.steps ? [literalSection('Reproduction steps', report.steps)] : []),
    ...(report.metadata ? [literalSection('Metadata', JSON.stringify(report.metadata, null, 2))] : []),
    ...(report.context ? [literalSection('Context', JSON.stringify(report.context, null, 2))] : []),
    ...(report.events ? [literalSection('Diagnostics', JSON.stringify(report.events, null, 2))] : []),
    ...(report.extensions ? [literalSection('Extensions', JSON.stringify(report.extensions, null, 2))] : []),
    literalSection('Automatic redactions', String(report.redactions))
  ]
  const markdown = sections.join('\n\n') + '\n'
  return new TextEncoder().encode(markdown).length <= REPORT_LIMITS.bytes ? markdown : null
}
