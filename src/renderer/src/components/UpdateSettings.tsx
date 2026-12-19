import { diagnosticDefinition, updateDiagnostic } from '@shared/diagnosticCodes'
import { createSupportContext } from '@shared/support'
import { Button } from '@heroui/react'
import { t, type MessageKey } from '@shared/i18n'
import { updateActions, type UpdateCommand, type UpdateStatus } from '@shared/updateStatus'
import { useAppStore } from '../store'

const labels: Record<UpdateCommand, MessageKey> = {
  check: 'updateCheck', download: 'updateDownload', apply: 'updateInstall',
  later: 'updateLater', retry: 'updateRetry', cancel: 'cancel', 'open-release': 'updateOpenRelease', 'open-setup': 'updateOpenSetup'
}
export function updateLabel(status: UpdateStatus): MessageKey {
  switch (status.phase) {
    case 'disabled': return status.reason === 'manual-package' ? 'updateManualPackage' : status.reason === 'development' ? 'updateDevelopment' : 'updateNotConfigured'
    case 'idle': return 'updateIdle'
    case 'checking': return 'updateChecking'
    case 'current': return 'updateCurrent'
    case 'manual-available': return 'updateAvailable'
    case 'available': return 'updateAvailable'
    case 'downloading': return 'updateGetting'
    case 'cancelling': return 'updateCancelling'
    case 'ready': return 'updateDownloaded'
    case 'later': return 'updateDeferred'
    case 'installing': return 'updateInstalling'
    case 'error': return status.retry === 'apply' ? 'updateInstallError' : status.retry === 'download' ? 'updateDownloadError' : 'updateCheckError'
  }
}
export function UpdateSettings() {
  const status = useAppStore(state => state.updateStatus)
  const locale = useAppStore(state => state.snapshot.locale)
  const version = useAppStore(state => state.version)
  return (
    <section className="flex flex-col gap-3 text-sm" aria-label={t(locale, 'updates')}>
      <p className="text-muted">{t(locale, 'updateInstalledVersion')} {version ?? '-'}</p>
      <p role="status">{t(locale, updateLabel(status))}{'version' in status && status.version ? ' · v' + status.version : ''}</p>
      {status.phase === 'error' ? <p className="text-xs text-muted font-mono">{diagnosticDefinition(updateDiagnostic(status))?.id} <button type="button" className="font-sans text-signal" onClick={() => {const context=createSupportContext(updateDiagnostic(status));if(context)useAppStore.getState().setDialog({id:'support',context})}}>{t(locale,'supportBug')}</button></p> : null}
      {status.phase === 'downloading' ? <progress aria-label={t(locale, 'updateGetting')} className="w-full" max={100} value={status.percent}>{status.percent}%</progress> : null}
      {'notes' in status && status.notes ? (
        <div className="rounded-md border border-hairline p-3">
          <p className="mb-2 text-muted">{t(locale, 'updateNotes')}</p>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-sans text-xs">{status.notes}</pre>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {updateActions(status).map(command => <Button key={command} size="sm" variant={command === 'open-setup' ? 'primary' : command === 'later' ? 'ghost' : 'secondary'} onPress={() => {
          void window.idleproject.updateCommand(command).catch(() => useAppStore.getState().setRuntimeIssue('renderer-operation'))
        }}>{t(locale, labels[command])}</Button>)}
      </div>
      {status.phase === 'manual-available' ? <><p className="break-all text-xs text-muted">{status.artifact}</p><p className="text-xs text-muted">{t(locale, status.setup ? 'updateSetupHint' : 'updateManualHint')}</p></> : <p className="text-xs text-muted">{t(locale, 'updateConsent')}</p>}
    </section>
  )
}
