import { diagnosticDefinition } from './diagnosticCodes'

export class RecoveryBudget {
  private readonly failures = new Map<string, { count: number; at: number }>()
  failure(key: string, now = Date.now()): number | null {
    const prior = this.failures.get(key)
    const count = prior && now - prior.at < 60_000 ? prior.count + 1 : 1
    this.failures.set(key, { count, at: now })
    return count <= 3 ? 1000 * 2 ** (count - 1) : null
  }
  reset(key: string): void { this.failures.delete(key) }
}

export function isNavigationFailure(code: number, mainFrame: boolean): boolean {
  return mainFrame && Number.isInteger(code) && code < 0 && code !== -3
}

export const DIAGNOSTIC_EVENTS = [
  'startup', 'startup-failed', 'shutdown', 'shutdown-failed', 'workspace-save-failed',
  'workspace-import-failed', 'workspace-export-failed', 'session-clear-failed',
  'game-load-failed', 'game-crash', 'game-retry', 'game-recovered', 'game-retry-exhausted',
  'shell-load-failed', 'shell-crash', 'shell-retry', 'shell-retry-exhausted',
  'renderer-boundary', 'renderer-operation', 'main-fatal', 'main-rejection',
  'ipc-rejected', 'metrics-failed', 'external-open-failed', 'update-failed',
  'update-download-failed', 'update-apply-failed', 'extension-unavailable', 'extension-failed',
  'marketplace-expired', 'marketplace-rejected', 'marketplace-install-failed', 'marketplace-unavailable',
  'marketplace-clock-rollback', 'marketplace-storage-error', 'workspace-view-refresh-failed', 'workspace-backup-recovered',
  'hub-catalog-failed'
] as const
export type DiagnosticEvent = typeof DIAGNOSTIC_EVENTS[number]
export type RuntimeIssue = 'game-load-failed' | 'game-retry' | 'game-recovered' | 'game-retry-exhausted' | 'renderer-operation' | 'session-clear-failed'
export function diagnosticEntry(event: DiagnosticEvent, code?: unknown, at = new Date()) {
  const definition = diagnosticDefinition(event)
  if (!definition || !(DIAGNOSTIC_EVENTS as readonly string[]).includes(event)) return null
  return { at: at.toISOString(), event, diagnosticId: definition.id, severity: definition.severity, ...(typeof code === 'number' && Number.isInteger(code) && Math.abs(code) <= 65536 ? { code } : {}) }
}
