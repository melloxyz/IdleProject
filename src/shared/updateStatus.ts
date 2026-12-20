export type UpdateCommand = 'check' | 'download' | 'apply' | 'later' | 'retry' | 'cancel' | 'open-release' | 'open-setup'
export type UpdateDisabledReason = 'development' | 'manual-package' | 'not-configured'
export type UpdateDetails = { version: string; notes: string }
export type WhatsNew = UpdateDetails
export type UpdateStatus =
  | { phase: 'idle' | 'checking' | 'current' }
  | { phase: 'disabled'; reason: UpdateDisabledReason }
  | ({ phase: 'available' | 'ready' | 'installing' | 'cancelling' } & UpdateDetails)
  | ({ phase: 'manual-available'; artifact: string; setup?: true } & UpdateDetails)
  | ({ phase: 'downloading'; percent: number } & UpdateDetails)
  | ({ phase: 'later'; downloaded: boolean } & UpdateDetails)
  | { phase: 'error'; retry: 'check' | 'download' | 'apply'; version?: string }

export function updateActions(status: UpdateStatus): UpdateCommand[] {
  switch (status.phase) {
    case 'idle': case 'current': return ['check']
    case 'manual-available': return status.setup ? ['open-setup', 'open-release', 'check'] : ['open-release', 'check']
    case 'available': return ['download', 'later']
    case 'downloading': return ['cancel']
    case 'ready': return ['apply', 'later']
    case 'later': return [status.downloaded ? 'apply' : 'download']
    case 'error': return status.retry === 'check' ? ['retry'] : ['retry', 'check']
    default: return []
  }
}
