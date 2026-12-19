import { diagnosticDefinition } from '@shared/diagnosticCodes'
import { createSupportContext } from '@shared/support'
import { hubText } from '@shared/catalog/hubView'
import { performanceText } from '@shared/performanceText'
import { extensionText } from '@shared/extensions/centerText'
import { updateLabel } from './UpdateSettings'
import { useShallow } from 'zustand/react/shallow'
import { t, type MessageKey } from '@shared/i18n'
import { RUNNING_START_WARN_AFTER, selectAggregateMetricLabels } from '@shared/metricsDisplay'
import type { LayoutMode, Locale } from '@shared/types'
import { activeAccount, shouldBlockSleep, visibleTabs } from '@shared/workspace'
import { useAppStore } from '../store'

const layoutLabel: Record<LayoutMode, MessageKey> = {
  grid: 'layoutGrid',
  single: 'layoutSingle',
  columns: 'layoutColumns',
  rows: 'layoutRows',
  free: 'layoutFree'
}

function AggregateMetricLabels({ locale }: { locale: Locale }) {
  const [cpu, ram, gpu, uptime] = useAppStore(useShallow(state => selectAggregateMetricLabels(state.expired ? null : state.metrics)))
  return (
    <>
      <span data-aggregate-metric="cpu">{t(locale, 'cpu')} {cpu}</span>
      <span data-aggregate-metric="ram">{t(locale, 'ram')} {ram}</span>
      {gpu !== null ? <span data-aggregate-metric="gpu">{t(locale, 'gpuProcess')} {gpu}</span> : null}
      <span data-aggregate-metric="uptime">{t(locale, 'uptime')} {uptime}</span>
    </>
  )
}

function PerformanceLink({locale}:{locale:Locale}) {
  const compact = useAppStore(state => state.compactMetrics)
  const warning = useAppStore(state => state.staleWarnings && state.staleRecovery > 0)
  const expired = useAppStore(state => state.expired)
  const label = performanceText(locale,'open')
  return <button type="button" data-performance-link title={label} className="flex min-w-0 items-center gap-2 truncate hover:text-foreground focus-visible:outline"
    onClick={() => useAppStore.getState().setPage('performance')}>
    <span className="sr-only">{label}</span>
    {compact ? <AggregateMetricLabels locale={locale} /> : performanceText(locale,'title')}
    {warning && <span className="text-signal">{performanceText(locale,expired?'stale':'recovering')}</span>}
  </button>
}

export function StatusBar() {
  const snapshot = useAppStore((state) => state.snapshot)
  const page = useAppStore(state => state.page)
  const hubOpen = page !== 'game'
  const version = useAppStore((state) => state.version)
  const updateStatus = useAppStore((state) => state.updateStatus)
  const issue = useAppStore(state => state.runtimeIssue)
  const issueLabel: Record<NonNullable<typeof issue>, MessageKey> = {
    'game-load-failed': 'runtimeGameLoadFailed', 'game-retry': 'runtimeGameRetry', 'game-recovered': 'runtimeGameRecovered',
    'game-retry-exhausted': 'runtimeGameStopped', 'renderer-operation': 'runtimeOperationFailed',
    'session-clear-failed': 'runtimeSessionClearFailed'
  }
  const diagnostic = diagnosticDefinition(issue)
  const locale = snapshot.locale
  const tab = hubOpen ? undefined : visibleTabs(snapshot).find((item) => item.id === snapshot.activeTabId)
  const account = hubOpen ? null : activeAccount(snapshot)
  const running = Object.values(snapshot.accounts).filter((item) => item.status === 'running').length
  const warnRunningStart = running > RUNNING_START_WARN_AFTER
  const sleepBlocked = shouldBlockSleep(snapshot)

  return (
    <footer className="flex h-8 items-center gap-3 border-t border-hairline bg-canvas px-4 font-mono text-xs tabular-nums text-muted">
      {issue ? <button className="max-w-64 truncate text-signal" role="status" title={t(locale, issueLabel[issue]) + (diagnostic && diagnostic.severity !== 'info' ? ' (' + diagnostic.id + ')' : '')} onClick={() => useAppStore.getState().setRuntimeIssue(null)}>{t(locale, issueLabel[issue])}</button> : <span className="text-signal">{t(locale, 'statusReady')}</span>}
      {diagnostic && diagnostic.severity !== 'info' ? <button type="button" className="max-w-32 truncate text-signal hover:text-foreground" title={t(locale,'supportBug')} onClick={() => {const context=createSupportContext(issue);if(context)useAppStore.getState().setDialog({id:'support',context})}}>{t(locale,'supportBug')}</button>:null}
      <span>{hubOpen ? (page === 'performance' ? performanceText(locale,'title') : page === 'mods' ? extensionText(locale,'title') : hubText(locale,'title')) : tab?.name ?? '-'}</span>
      <span>{tab ? t(locale, layoutLabel[tab.layout]) : '-'}</span>
      <span>{account?.name ?? '-'}</span>
      <span className="flex-1" />
      <span>
        {running} {t(locale, 'runningCount')}
      </span>
      {sleepBlocked ? <span role="status">{t(locale, 'sleepBlocked')}</span> : null}
      {warnRunningStart ? <span className="text-signal">{t(locale, 'runningStartWarning')}</span> : null}
      <PerformanceLink locale={locale} />
      {!['idle', 'disabled', 'current'].includes(updateStatus.phase) ? (
        <button className="max-w-44 truncate text-signal" title={t(locale, updateLabel(updateStatus))} onClick={() => useAppStore.getState().setDialog({ id: 'settings', tab: 'updates' })}>
          {updateStatus.phase === 'downloading' ? updateStatus.percent + '%' : t(locale, updateLabel(updateStatus))}
        </button>
      ) : null}
      <button className="text-muted hover:text-foreground" onClick={() => void window.idleproject.openDiagnostics().then(ok => { if (!ok) useAppStore.getState().setRuntimeIssue('renderer-operation') }).catch(() => useAppStore.getState().setRuntimeIssue('renderer-operation'))}>{t(locale, 'runtimeDiagnostics')}</button>
      {version ? <span title={version} aria-label={'Version ' + version}>v{version}</span> : null}
    </footer>
  )
}

