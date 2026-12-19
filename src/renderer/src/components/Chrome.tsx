import { isWebUrl } from '@shared/security'
import type { ReactNode } from 'react'
import {
  ArrowLeft,
  Activity,
  Gamepad2,
  Puzzle,
  ArrowRight,
  Home,
  LayoutGrid,
  Columns2,
  Rows2,
  Square,
  Move,
  Minus,
  History,
  Plus,
  RotateCw,
  Settings,
  LifeBuoy,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import { Button, Dropdown, Label } from '@heroui/react'
import { t } from '@shared/i18n'
import { performanceText } from '@shared/performanceText'
import { returnFromAppPage } from '@shared/catalog/appPage'
import { hubText } from '@shared/catalog/hubView'
import { extensionText } from '@shared/extensions/centerText'
import type { LayoutMode, Locale } from '@shared/types'
import { activeAccount, archivedTabs, visibleTabs } from '@shared/workspace'
import { dispatch, useAppStore } from '../store'

function IconButton({
  label,
  onPress,
  disabled,
  id,
  children
}: {
  id?: string
  label: string
  onPress: () => void
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <Button
      id={id}
      isIconOnly
      size="sm"
      variant="ghost"
      aria-label={label}
      isDisabled={disabled}
      onPress={onPress}
      className="app-no-drag rounded-full text-muted hover:text-foreground"
    >
      {children}
    </Button>
  )
}


function RecentlyClosed({ locale }: { locale: Locale }) {
  const snapshot = useAppStore((state) => state.snapshot)
  const closed = archivedTabs(snapshot)
  return (
    <Dropdown className="app-no-drag h-full justify-center">
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        isDisabled={closed.length === 0}
        aria-label={t(locale, 'recentlyClosed')}
        className="chrome-tab-new"
      >
        <History className="size-4" />
      </Button>
      <Dropdown.Popover placement="bottom start" className="w-52">
        <Dropdown.Menu
          onAction={(key) => {
            void dispatch({ type: 'tab/reopen', id: String(key) })
          }}
        >
          {closed.map((item) => (
            <Dropdown.Item key={item.id} id={item.id} textValue={item.name}>
              <Label>{item.name}</Label>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}

export function Chrome() {
  const snapshot = useAppStore((state) => state.snapshot)
  const page = useAppStore(state => state.page)
  const hubOpen = page !== 'game'
  const nav = useAppStore((state) => state.nav)
  const urlDraft = useAppStore((state) => state.urlDraft)
  const platform = useAppStore((state) => state.platform)
  const locale = snapshot.locale
  const tabs = visibleTabs(snapshot)
  const tab = hubOpen ? null : tabs.find((item) => item.id === snapshot.activeTabId) ?? null
  const account = hubOpen ? null : activeAccount(snapshot)
  const accountNav = account ? nav[account.id] : undefined

  const go = (kind: 'back' | 'forward' | 'reload' | 'home') => {
    if (!account) {
      return
    }
    void window.idleproject.navigate({ kind, accountId: account.id })
  }

  const setLayout = (layout: LayoutMode) => {
    if (!tab) {
      return
    }
    void dispatch({ type: 'tab/layout', id: tab.id, layout })
  }

  return (
    <header className="bg-tab-strip">
      <div className="app-drag flex h-9 items-stretch">
        {platform === 'darwin' ? <div className="w-[72px] shrink-0" /> : null}
        <div className="chrome-tabstrip min-w-0 flex-1">
        <button type="button" data-app-page="catalog" className={`chrome-tab hub-tab ${page === 'catalog' ? 'is-active' : ''}`} aria-label={hubText(locale,'title')} aria-current={page === 'catalog' ? 'page' : undefined} onClick={() => useAppStore.getState().setPage('catalog')}><span className="chrome-tab-surface"/><span className="chrome-tab-label flex items-center gap-1.5"><Gamepad2 className="size-4 shrink-0"/>{hubText(locale,'title')}</span></button>
        <button type="button" data-app-page="mods" className={`chrome-tab hub-tab ${page === 'mods' ? 'is-active' : ''}`} aria-label={extensionText(locale,'title')} aria-current={page === 'mods' ? 'page' : undefined} onClick={() => useAppStore.getState().setPage('mods','installed')}><span className="chrome-tab-surface"/><span className="chrome-tab-label flex items-center gap-1.5"><Puzzle className="size-4 shrink-0"/>{extensionText(locale,'title')}</span></button>
        <button type="button" data-app-page="performance" className={`chrome-tab hub-tab performance-tab ${page === 'performance' ? 'is-active' : ''}`} aria-label={performanceText(locale,'title')} title={performanceText(locale,'title')} aria-current={page === 'performance' ? 'page' : undefined} onClick={() => useAppStore.getState().setPage('performance')}><span className="chrome-tab-surface"/><span className="chrome-tab-label flex items-center gap-1.5"><Activity className="size-4 shrink-0"/><span className="performance-tab-text">{performanceText(locale,'title')}</span></span></button>
        {tabs.map((item) => {
          const active = !hubOpen && item.id === snapshot.activeTabId
          return (
            <div
              key={item.id}
              className={`chrome-tab ${active ? 'is-active' : ''}`}
              onClick={() => void dispatch({ type: 'tab/activate', id: item.id })}
              onDoubleClick={() => useAppStore.getState().setDialog({ id: 'tab-rename', tabId: item.id })}
            >
              <span className="chrome-tab-surface" />
              <button type="button" className="chrome-tab-label" aria-current={active ? 'page' : undefined} onClick={event => {event.stopPropagation();void dispatch({ type: 'tab/activate', id: item.id })}}>{item.name}</button>
              <button
                type="button"
                className="chrome-tab-close"
                aria-label={t(locale, 'closeTab')}
                onClick={(event) => {
                  event.stopPropagation()
                  useAppStore.getState().setDialog({id:'tab-remove',tabId:item.id})
                }}
              >
                <X className="size-3" />
              </button>
            </div>
          )
        })}
        <button
          type="button"
          className="chrome-tab-new"
          aria-label={t(locale, 'newTab')}
          onClick={() => useAppStore.getState().setPage('catalog')}
        >
          <Plus className="size-4" />
        </button>
        <RecentlyClosed locale={locale} />
        <div className="min-w-2 flex-1" />
        </div>
        <div className="app-no-drag flex shrink-0 items-center gap-1 pr-2">
          <IconButton id="support-trigger" label={t(locale, 'supportTitle')} onPress={() => useAppStore.getState().setDialog({ id: 'support' })}>
            <LifeBuoy className="size-4" />
          </IconButton>
          <IconButton label={t(locale, 'settings')} onPress={() => useAppStore.getState().setDialog({ id: 'settings' })}>
            <Settings className="size-4" />
          </IconButton>
          {platform !== 'darwin' ? (
            <>
              <IconButton label={t(locale, 'minimize')} onPress={() => void window.idleproject.windowControl('min')}>
                <Minus className="size-4" />
              </IconButton>
              <IconButton label={t(locale, 'maximize')} onPress={() => void window.idleproject.windowControl('max')}>
                <Square className="size-3.5" />
              </IconButton>
              <IconButton label={t(locale, 'closeWindow')} onPress={() => void window.idleproject.windowControl('close')}>
                <X className="size-4" />
              </IconButton>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex h-11 items-center gap-1 bg-canvas px-2">
        <IconButton label={page==='performance'?performanceText(locale,'return'):hubOpen ? hubText(locale,'return') : t(locale, 'back')} disabled={hubOpen ? returnFromAppPage(page,snapshot.activeTabId,snapshot.tabs)===page : !accountNav?.canGoBack} onPress={() => hubOpen ? useAppStore.getState().setPage(returnFromAppPage(page,snapshot.activeTabId,snapshot.tabs)) : go('back')}>
          <ArrowLeft className="size-4" />
        </IconButton>
        <IconButton label={t(locale, 'forward')} disabled={!accountNav?.canGoForward} onPress={() => go('forward')}>
          <ArrowRight className="size-4" />
        </IconButton>
        <IconButton label={t(locale, 'reload')} disabled={!account} onPress={() => go('reload')}>
          <RotateCw className="size-4" />
        </IconButton>
        <IconButton label={t(locale, 'home')} disabled={!account} onPress={() => go('home')}>
          <Home className="size-4" />
        </IconButton>
        <input
          id="url-bar"
          value={hubOpen ? '' : urlDraft}
          disabled={!account}
          aria-label={t(locale, 'urlBar')}
          className="h-8 flex-1 rounded-full border-0 bg-field px-3 font-mono text-xs text-foreground outline-none ring-0 focus:ring-2 focus:ring-ink"
          onFocus={() => useAppStore.getState().setUrlFocused(true)}
          onBlur={() => useAppStore.getState().setUrlFocused(false)}
          onChange={(event) => useAppStore.getState().setUrlDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && account && isWebUrl(urlDraft, true)) {
              void window.idleproject.navigate({ kind: 'load', accountId: account.id, url: urlDraft })
            }
          }}
        />
        <IconButton
          label={account?.muted ? t(locale, 'unmute') : t(locale, 'mute')}
          disabled={!account}
          onPress={() => account && void dispatch({ type: 'account/setMuted', id: account.id, muted: !account.muted })}
        >
          {account?.muted ? <VolumeX className="size-4 text-red-500" data-audio-state="muted" /> : <Volume2 className={account?'size-4 text-emerald-500':'size-4'} data-audio-state={account?'enabled':undefined} />}
        </IconButton>
        <IconButton
          label={t(locale, 'reloadAll')}
          disabled={!tab}
          onPress={() => tab && void window.idleproject.navigate({ kind: 'reload-tab', tabId: tab.id })}
        >
          <RotateCw className="size-4" />
        </IconButton>
        <div className="mx-1 h-5 w-px bg-hairline" />
        <IconButton label={t(locale, 'layoutGrid')} disabled={!tab} onPress={() => setLayout('grid')}>
          <LayoutGrid className={`size-4 ${tab?.layout === 'grid' ? 'text-signal' : ''}`} />
        </IconButton>
        <IconButton label={t(locale, 'layoutSingle')} disabled={!tab} onPress={() => setLayout('single')}>
          <Square className={`size-4 ${tab?.layout === 'single' ? 'text-signal' : ''}`} />
        </IconButton>
        <IconButton label={t(locale, 'layoutColumns')} disabled={!tab} onPress={() => setLayout('columns')}>
          <Columns2 className={`size-4 ${tab?.layout === 'columns' ? 'text-signal' : ''}`} />
        </IconButton>
        <IconButton label={t(locale, 'layoutRows')} disabled={!tab} onPress={() => setLayout('rows')}>
          <Rows2 className={`size-4 ${tab?.layout === 'rows' ? 'text-signal' : ''}`} />
        </IconButton>
        <IconButton label={t(locale, 'layoutFree')} disabled={!tab} onPress={() => setLayout('free')}>
          <Move className={`size-4 ${tab?.layout === 'free' ? 'text-signal' : ''}`} />
        </IconButton>
      </div>
    </header>
  )
}
