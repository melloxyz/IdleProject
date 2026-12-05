import { diagnosticDefinition } from '@shared/diagnosticCodes'
import { Component, type ReactNode } from 'react'
import { Button } from '@heroui/react'
import { t } from '@shared/i18n'
import { useAppStore } from '../store'

export class RuntimeBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() {
    void window.idleproject?.reportRuntimeIssue('renderer-boundary').catch(() => undefined)
  }
  render() {
    if (!this.state.failed) return this.props.children
    const locale = useAppStore.getState().snapshot.locale
    return (
      <main role="alert" className="flex h-screen flex-col items-center justify-center gap-4 bg-canvas p-8 text-center">
        <p className="text-xl font-semibold">{t(locale, 'runtimeInterfaceFailed')}</p>
        <p className="text-xs text-muted font-mono">{diagnosticDefinition('renderer-boundary')?.id}</p>
        <p className="max-w-md text-sm text-muted">{t(locale, 'runtimeReloadHint')}</p>
        <Button onPress={() => location.reload()}>{t(locale, 'runtimeReload')}</Button>
        <Button variant="secondary" onPress={() => void window.idleproject?.openDiagnostics().catch(() => undefined)}>{t(locale, 'runtimeDiagnostics')}</Button>
      </main>
    )
  }
}
