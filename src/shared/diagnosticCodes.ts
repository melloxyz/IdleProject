import type { DiagnosticEvent } from './resilience'
import type { MarketplaceStatus } from './marketplace/view'
import type { CenterResult } from './extensions/center'
import type { UpdateStatus } from './updateStatus'

type Severity = 'info' | 'warning' | 'error' | 'fatal'
type Recovery = 'none' | 'retry-game' | 'restart-app' | 'check-storage' | 'check-diagnostics' | 'retry-update' | 'refresh-catalog' | 'check-clock' | 'review-extension'
type Definition = Readonly<{id:string;severity:Severity;recovery:Recovery}>
const define = (id:string,severity:Severity,recovery:Recovery='none'):Definition => Object.freeze({id,severity,recovery})
const definitions = {
  startup:define('CORE-010','info'),
  'startup-failed':define('CORE-002','fatal','check-storage'),
  shutdown:define('CORE-011','info'),
  'shutdown-failed':define('CORE-003','error','check-diagnostics'),
  'workspace-save-failed':define('DATA-001','error','check-storage'),
  'workspace-import-failed':define('DATA-002','warning','check-storage'),
  'workspace-export-failed':define('DATA-003','warning','check-storage'),
  'workspace-view-refresh-failed':define('DATA-005','warning','restart-app'),
  'workspace-backup-recovered':define('DATA-006','warning','check-diagnostics'),
  'hub-catalog-failed':define('HUB-001','warning','refresh-catalog'),
  'session-clear-failed':define('DATA-004','error','check-diagnostics'),
  'game-load-failed':define('GAME-001','warning','retry-game'),
  'game-crash':define('GAME-002','error','retry-game'),
  'game-retry':define('GAME-003','info'),
  'game-recovered':define('GAME-004','info'),
  'game-retry-exhausted':define('GAME-005','error','retry-game'),
  'shell-load-failed':define('CORE-004','error','restart-app'),
  'shell-crash':define('CORE-005','error','restart-app'),
  'shell-retry':define('CORE-012','info'),
  'shell-retry-exhausted':define('CORE-006','error','restart-app'),
  'renderer-boundary':define('CORE-007','error','restart-app'),
  'renderer-operation':define('CORE-008','warning','check-diagnostics'),
  'main-fatal':define('CORE-001','fatal','restart-app'),
  'main-rejection':define('CORE-009','error','check-diagnostics'),
  'ipc-rejected':define('SEC-001','warning','check-diagnostics'),
  'metrics-failed':define('PERF-001','warning','check-diagnostics'),
  'external-open-failed':define('CORE-013','warning','check-diagnostics'),
  'update-failed':define('UPD-001','warning','retry-update'),
  'update-download-failed':define('UPD-002','warning','retry-update'),
  'update-apply-failed':define('UPD-003','error','retry-update'),
  'extension-unavailable':define('EXT-001','error','check-storage'),
  'extension-failed':define('EXT-002','warning','review-extension'),
  'marketplace-expired':define('MKT-001','warning','refresh-catalog'),
  'marketplace-rejected':define('MKT-002','error','refresh-catalog'),
  'marketplace-install-failed':define('MKT-003','warning','refresh-catalog'),
  'marketplace-unavailable':define('MKT-004','warning','refresh-catalog'),
  'marketplace-clock-rollback':define('MKT-005','error','check-clock'),
  'marketplace-storage-error':define('MKT-006','error','check-diagnostics')
} satisfies Record<DiagnosticEvent,Definition>
export function diagnosticDefinition(event:unknown):Definition|null {
  return typeof event==='string'&&Object.hasOwn(definitions,event)?definitions[event as DiagnosticEvent]:null
}
export function marketplaceDiagnostic(status:MarketplaceStatus):DiagnosticEvent|null {
  switch(status){
    case 'expired':return 'marketplace-expired'
    case 'rejected':return 'marketplace-rejected'
    case 'unavailable':return 'marketplace-unavailable'
    case 'clock-rollback':return 'marketplace-clock-rollback'
    case 'storage-error':return 'marketplace-storage-error'
    default:return null
  }
}
export function extensionDiagnostic(status:CenterResult['status'],marketplace=false):DiagnosticEvent|null {
  return status==='unavailable'||status==='failed'?(marketplace?'marketplace-install-failed':status==='unavailable'?'extension-unavailable':'extension-failed'):null
}
export function updateDiagnostic(status:UpdateStatus):DiagnosticEvent|null {
  return status.phase==='error'?(status.retry==='download'?'update-download-failed':status.retry==='apply'?'update-apply-failed':'update-failed'):null
}
const noisy:ReadonlySet<DiagnosticEvent>=new Set(['metrics-failed','ipc-rejected','hub-catalog-failed','marketplace-expired','marketplace-rejected','marketplace-unavailable','marketplace-clock-rollback','marketplace-storage-error','extension-unavailable','extension-failed','marketplace-install-failed'])
/** Process-local, fixed-cardinality rate limit. No account keys or arbitrary context. */
export class DiagnosticThrottle {
  private readonly last = new Map<DiagnosticEvent,number>()
  allow(event:DiagnosticEvent,now=Date.now()):boolean {
    if(!noisy.has(event))return true
    const prior=this.last.get(event)
    if(prior!==undefined&&now>=prior&&now-prior<30000)return false
    this.last.set(event,now)
    return true
  }
}
