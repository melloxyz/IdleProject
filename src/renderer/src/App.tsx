import { useEffect, useState } from 'react'
import { I18nProvider } from '@heroui/react'
import { chromeAriaLocale, chromeHtmlLang } from '@shared/i18n'
import { activeAccount } from '@shared/workspace'
import { Shell } from './components/Shell'
import { useAppStore } from './store'

export function App() {
  const [bootFailed, setBootFailed] = useState(false)
  const locale = useAppStore((state) => state.snapshot.locale)
  const theme = useAppStore((state) => state.snapshot.theme)

  useEffect(() => {
    const root = document.documentElement
    const themeName = theme === 'light' ? 'mobbin-light' : 'mobbin-dark'
    root.classList.toggle('dark', theme !== 'light')
    root.classList.toggle('light', theme === 'light')
    root.dataset.theme = themeName
    root.lang = chromeHtmlLang(locale)
  }, [locale, theme])

  useEffect(() => {
    let cancelled = false
    const store = useAppStore.getState()
    void Promise.all([window.idleproject.getState(), window.idleproject.getPlatform(), window.idleproject.getVersion(), window.idleproject.isPortable(), window.idleproject.getWhatsNew().catch(() => null)]).then(
      ([snapshot, platform, version, portable, notice]) => {
        if (cancelled) {
          return
        }
        store.setSnapshot(snapshot)
        store.setMeta({ platform, version, portable })
        if (notice?.version === version && useAppStore.getState().dialog.id === 'none') store.setDialog({ id: 'whats-new', notice })
        const account = activeAccount(snapshot)
        if (account) {
          store.setUrlDraft(account.url)
        }

      }
    ).catch(() => { if (!cancelled) setBootFailed(true) })
    const onError = () => {
      useAppStore.getState().setRuntimeIssue('renderer-operation')
      void window.idleproject.reportRuntimeIssue('renderer-operation').catch(() => undefined)
    }
    window.addEventListener('unhandledrejection', onError)
    window.addEventListener('error', onError)
    const offIssue = window.idleproject.onRuntimeIssue(issue => useAppStore.getState().setRuntimeIssue(issue))
    const offState = window.idleproject.onState((snapshot) => useAppStore.getState().setSnapshot(snapshot))
    const offMetrics = window.idleproject.onMetrics((metrics) => useAppStore.getState().setMetrics(document.hidden ? null : metrics))
    // One deadline for the entire shell. Ordinary samples never trigger a second store update.
    let deadline: number | undefined
    const offExpiry = useAppStore.subscribe((next, previous) => {
      if (next.metrics === previous.metrics && next.metricsReceivedAt === previous.metricsReceivedAt) return
      window.clearTimeout(deadline)
      if (!next.metrics || next.metricsReceivedAt === null || document.hidden) return
      const received = next.metricsReceivedAt
      deadline = window.setTimeout(() => {
        const current = useAppStore.getState()
        if (current.metricsReceivedAt === received && !current.metricsPaused && !document.hidden) {
          useAppStore.setState({ expired: true, staleRecovery: 2 })
        }
      }, 3000)
    })
    const invalidateHiddenMetrics=()=>{if(document.hidden)useAppStore.getState().setMetrics(null)}
    document.addEventListener('visibilitychange',invalidateHiddenMetrics)
    const offNav = window.idleproject.onNavigation((nav) => useAppStore.getState().setNav(nav))
    let receivedUpdate = false
    const offUpdate = window.idleproject.onUpdate((status) => { receivedUpdate = true; useAppStore.getState().setUpdateStatus(status) })
    void window.idleproject.getUpdateStatus().then(status => { if (!cancelled && !receivedUpdate) store.setUpdateStatus(status) }).catch(onError)
    return () => {
      cancelled = true
      window.removeEventListener('unhandledrejection', onError)
      window.removeEventListener('error', onError)
      offIssue()
      offState()
      offMetrics()
      offExpiry()
      window.clearTimeout(deadline)
      document.removeEventListener('visibilitychange',invalidateHiddenMetrics)
      offNav()
      offUpdate()
    }
  }, [])

  if (bootFailed) throw new Error('Interface initialization failed')
  return (
    <I18nProvider locale={chromeAriaLocale(locale)}>
      <Shell />
    </I18nProvider>
  )
}
