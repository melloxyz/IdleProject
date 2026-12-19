import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ExternalLink,
  Puzzle,
  RotateCw,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import { Button } from '@heroui/react'
import { layoutPanels } from '@shared/layout'
import { sameRect, sameStageReport } from '@shared/performance'
import { t } from '@shared/i18n'
import type { Rect, StageReport } from '@shared/types'
import { accountsForTab, visibleTabs } from '@shared/workspace'
import { dispatch, useAppStore } from '../store'
import { GamesHub } from './GamesHub'
import { PerformancePage } from './performance/PerformancePage'
import { ExtensionSettings } from './ExtensionSettings'
import { isGamePage } from '@shared/catalog/appPage'
import { companionEligible,companionText,nativeCompanionPanels,type CompanionHud } from '@shared/extensions/companion'
import { CompanionPanel } from './CompanionPanel'
import type { CenterEntry } from '@shared/extensions/center'

const emptyRect: Rect = { x: 0, y: 0, width: 0, height: 0 }

export function Stage({extension,companionId,capture,onCompanion,onCompanionClose}:{extension:CenterEntry|null;capture:{hud:CompanionHud;at:number}|null;companionId:string|null;onCompanion:(id:string)=>void;onCompanionClose:()=>void}) {
  const snapshot = useAppStore((state) => state.snapshot)
  const page = useAppStore(state => state.page)
  const modsSection = useAppStore(state => state.modsSection)
  const hubOpen = !isGamePage(page)
  const hydrated = useAppStore(state => state.hydrated)
  const dialog = useAppStore((state) => state.dialog)
  const popoverOpen = useAppStore((state) => state.popoverOpen)
  const urlFocused = useAppStore((state) => state.urlFocused)
  const ref = useRef<HTMLDivElement>(null)
  const lastReport = useRef<StageReport | null>(null)
  const [stage, setStage] = useState<Rect>(emptyRect)
  const locale = snapshot.locale
  const tab = hubOpen ? null : visibleTabs(snapshot).find((item) => item.id === snapshot.activeTabId) ?? null
  const accounts = tab ? accountsForTab(snapshot, tab.id) : []
  const running = accounts.filter((account) => account.status === 'running')
  const firstAccount = accounts[0]
  const panels = tab ? layoutPanels(stage, tab, snapshot.accounts) : []
  const companionGeometry=panels.find(panel=>panel.accountId===companionId)

  useLayoutEffect(() => {
    const node = ref.current
    if (!node) {
      return
    }
    const report = () => {
      const box = node.getBoundingClientRect()
      const nextStage = { x: box.x, y: box.y, width: box.width, height: box.height }
      setStage(previous => sameRect(previous, nextStage) ? previous : nextStage)
      const nextPanels = tab ? layoutPanels(nextStage, tab, snapshot.accounts) : []
      const showCompanion=nextPanels.some(panel=>panel.accountId===companionId)
      const nextReport = { stage: nextStage, overlayOpen: hubOpen || !hydrated || dialog.id !== 'none' || popoverOpen,
        chromeEditable: urlFocused, panels: hubOpen ? [] : nativeCompanionPanels(nextPanels,showCompanion&&companionId?[companionId]:[]) }
      if (!sameStageReport(lastReport.current, nextReport)) {
        window.idleproject.reportStage(nextReport)
        lastReport.current = nextReport
      }
    }
    const observer = new ResizeObserver(report)
    observer.observe(node)
    report()
    window.addEventListener('resize', report)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', report)
    }
  }, [tab, snapshot.activeTabId, snapshot.accounts, dialog.id, popoverOpen, urlFocused, hubOpen, hydrated, companionId])

  return (
    <section ref={ref} className="relative h-full overflow-hidden bg-background">
      {!hydrated ? null : page === 'catalog' ? <GamesHub /> : page === 'performance' ? <PerformancePage /> : page === 'mods' ? (
        <div className="h-full overflow-y-auto p-4 sm:p-6" data-testid="mods-page">
          <div className="mx-auto max-w-5xl"><ExtensionSettings section={modsSection} onSectionChange={section=>useAppStore.getState().setPage('mods',section)} /></div>
        </div>
      ) : !tab ? (
        <div className="flex h-full items-center justify-center">
          <div className="max-w-md px-6 text-center">
            <p className="text-2xl font-semibold">{t(locale, 'emptyTitle')}</p>
            <p className="mt-2 text-sm text-muted">{t(locale, 'emptyBody')}</p>
            <Button className="mt-5" onPress={() => useAppStore.getState().setDialog({ id: 'tab-create' })}>
              {t(locale, 'emptyCta')}
            </Button>
          </div>
        </div>
      ) : running.length === 0 ? (
        <div className="flex h-full items-center justify-center">
          <div className="max-w-md px-6 text-center">
            <p className="text-xl font-semibold">{t(locale, 'noRunning')}</p>
            <p className="mt-2 text-sm text-muted">{t(locale, 'noRunningBody')}</p>
            {firstAccount ? (
              <Button
                className="mt-5"
                onPress={() => void dispatch({ type: 'account/setStatus', id: firstAccount.id, status: 'running' })}
              >
                {t(locale, 'startAccount')}
              </Button>
            ) : (
              <Button className="mt-5" onPress={() => useAppStore.getState().setDialog({ id: 'account-create' })}>
                {t(locale, 'addAccount')}
              </Button>
            )}
          </div>
        </div>
      ) : (
        panels.map((panel) => {
          const account = snapshot.accounts[panel.accountId]
          if (!account) {
            return null
          }
          return (
            <div
              key={account.id}
              className="absolute overflow-hidden rounded-sm ring-1 ring-black/40"
              style={{
                left: panel.marquee.x - stage.x,
                top: panel.marquee.y - stage.y,
                width: panel.marquee.width,
                height: panel.frame.height
              }}
            >
              <div
                className="flex h-[30px] items-center gap-2 px-2"
                style={{ background: account.color }}
                onPointerDown={(event) => {
                  if (tab.layout !== 'free' || event.button !== 0) {
                    return
                  }
                  const startX = event.clientX
                  const startY = event.clientY
                  const origin = account.freeBounds ?? { x: 0, y: 0, w: 0.4, h: 0.4 }
                  const move = (next: PointerEvent) => {
                    const box = ref.current?.getBoundingClientRect()
                    if (!box) {
                      return
                    }
                    const dx = (next.clientX - startX) / Math.max(box.width, 1)
                    const dy = (next.clientY - startY) / Math.max(box.height, 1)
                    void dispatch({
                      type: 'account/setFreeBounds',
                      id: account.id,
                      bounds: {
                        x: Math.min(0.8, Math.max(0, origin.x + dx)),
                        y: Math.min(0.8, Math.max(0, origin.y + dy)),
                        w: origin.w,
                        h: origin.h
                      }
                    })
                  }
                  const up = () => {
                    window.removeEventListener('pointermove', move)
                    window.removeEventListener('pointerup', up)
                  }
                  window.addEventListener('pointermove', move)
                  window.addEventListener('pointerup', up)
                }}
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left text-xs font-semibold text-black/80"
                  onClick={() => void dispatch({ type: 'account/activate', id: account.id })}
                >
                  {account.name} · {account.url.replace(/^https?:\/\//, '')}
                </button>
                <div className="flex items-center gap-0.5">
                  {extension?.dashboard&&companionEligible(account.homeUrl)&&!account.poppedOut?<Mini label={companionText(locale,'title')} onPress={()=>onCompanion(account.id)}><Puzzle className="size-3.5"/></Mini>:null}
                  <Mini
                    label={account.muted ? t(locale, 'unmute') : t(locale, 'mute')}
                    onPress={() => void dispatch({ type: 'account/setMuted', id: account.id, muted: !account.muted })}
                  >
                    {account.muted ? <VolumeX className="size-3.5 text-red-600" data-audio-state="muted" /> : <Volume2 className="size-3.5 text-emerald-700" data-audio-state="enabled" />}
                  </Mini>
                  <Mini
                    label={t(locale, 'popOut')}
                    onPress={() => void dispatch({ type: 'account/setPoppedOut', id: account.id, poppedOut: true })}
                  >
                    <ExternalLink className="size-3.5" />
                  </Mini>
                  <Mini
                    label={t(locale, 'reload')}
                    onPress={() => void window.idleproject.navigate({ kind: 'reload', accountId: account.id })}
                  >
                    <RotateCw className="size-3.5" />
                  </Mini>
                  <Mini
                    label={t(locale, 'zoomOut')}
                    onPress={() =>
                      void dispatch({ type: 'account/setZoom', id: account.id, zoomFactor: account.zoomFactor - 0.1 })
                    }
                  >
                    <ZoomOut className="size-3.5" />
                  </Mini>
                  <Mini
                    label={t(locale, 'zoomIn')}
                    onPress={() =>
                      void dispatch({ type: 'account/setZoom', id: account.id, zoomFactor: account.zoomFactor + 0.1 })
                    }
                  >
                    <ZoomIn className="size-3.5" />
                  </Mini>
                  <Mini
                    label={t(locale, 'stopAccount')}
                    onPress={() => void dispatch({ type: 'account/setStatus', id: account.id, status: 'closed' })}
                  >
                    <X className="size-3.5" />
                  </Mini>
                </div>
              </div>
            </div>
          )
        })
      )}
      {extension?.dashboard&&companionId&&companionGeometry?<div key={companionId+extension.digest} className="absolute z-20 overflow-hidden" style={{left:companionGeometry.contents.x-stage.x,top:companionGeometry.contents.y-stage.y,width:companionGeometry.contents.width,height:companionGeometry.contents.height,transition:'none'}}><CompanionPanel extension={extension} capture={capture} accountId={companionId} onClose={onCompanionClose}/></div>:null}
    </section>
  )
}

function Mini({
  label,
  onPress,
  children
}: {
  label: string
  onPress: () => void
  children: ReactNode
}) {
  return (
    <Button
      isIconOnly
      size="sm"
      variant="ghost"
      aria-label={label}
      onPress={onPress}
      className="h-6 min-w-6 text-black/80"
    >
      {children}
    </Button>
  )
}
