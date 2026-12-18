import { useState, type ReactNode } from 'react'
import { CircleStop, EllipsisVertical, PanelLeftClose, PanelLeftOpen, Play, Plus, RotateCcw, Square } from 'lucide-react'
import { Button, Dropdown, Label, Tooltip } from '@heroui/react'
import { useShallow } from 'zustand/react/shallow'
import { ACCOUNT_COLORS, type Account, type Locale } from '@shared/types'
import { hubText } from '@shared/catalog/hubView'
import { performanceText } from '@shared/performanceText'
import { extensionText } from '@shared/extensions/centerText'
import { t } from '@shared/i18n'
import { compactAccount, compactTab } from '@shared/compactMetrics'
import { accountsForTab, visibleTabs } from '@shared/workspace'
import { dispatch, useAppStore } from '../store'

function FooterIcon({
  label,
  disabled,
  onPress,
  children
}: {
  label: string
  disabled?: boolean
  onPress: () => void
  children: ReactNode
}) {
  return (
    <Tooltip delay={400}>
      <Button isIconOnly size="sm" aria-label={label} isDisabled={disabled} onPress={onPress}>
        {children}
      </Button>
      <Tooltip.Content className="max-w-52 px-2 py-1 text-xs">{label}</Tooltip.Content>
    </Tooltip>
  )
}

function AccountMetricLabels({ accountId, locale }: { accountId: string; locale: Locale }) {
  const [cpu, ram, status] = useAppStore(useShallow(state =>
    compactAccount(state.expired ? null : state.metrics, accountId, state.expired, state.metricsPaused)))
  if (status !== 'measured' && status !== 'warmup' && status !== 'unavailable') {
    return <span data-account-metrics={accountId}>{performanceText(locale,status)}</span>
  }
  return (
    <span data-account-metrics={accountId} className="flex gap-2 font-mono text-[11px] tabular-nums text-muted">
      <span>{status === 'warmup' ? performanceText(locale,'warmup') : t(locale, 'cpu')+' '+cpu}</span>
      <span>{t(locale, 'ram')} {ram}</span>
    </span>
  )
}

function TabSummary({ id, running, locale }: { id:string; running:number; locale:Locale }) {
  const [cpu, ram, partial, overlap] = useAppStore(useShallow(state =>
    compactTab(state.expired ? null : state.metrics, id, running)))
  const note = [partial ? performanceText(locale,'incomplete') : '', overlap ? performanceText(locale,'crossTab') : ''].filter(Boolean).join(' · ')
  return <div className="px-3 pb-2 text-xs tabular-nums text-muted" data-tab-metrics={id}>
    <p>{t(locale,'cpu')} {cpu} · {t(locale,'ram')} {ram}</p>
    {note && <p>{note}</p>}
  </div>
}

function AccountRow({ account, active }: { account: Account; active: boolean }) {
  const locale = useAppStore(state => state.snapshot.locale)
  const compact = useAppStore(state => state.compactMetrics)
  const running = account.status === 'running'
  const [menuOpen, setMenuOpen] = useState(false)
  const setMenu = (open: boolean) => {
    setMenuOpen(open)
    useAppStore.getState().setPopoverOpen(open)
  }

  return (
    <div
      className={`group relative flex items-start gap-2 rounded-lg px-3 py-2 ${
        active ? 'bg-canvas-soft' : 'hover:bg-canvas-soft/70'
      }`}
      onContextMenu={(event) => {
        event.preventDefault()
        setMenu(true)
      }}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-start gap-2 text-left"
        onClick={() => void dispatch({ type: 'account/activate', id: account.id })}
        onDoubleClick={() =>
          void dispatch({
            type: 'account/setStatus',
            id: account.id,
            status: running ? 'closed' : 'running'
          })
        }
      >
        <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: account.color }} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{account.name}</span>
          <span className="mt-0.5 flex min-w-0 flex-col gap-0.5 text-xs">
            <span className={running ? 'text-signal' : 'text-faint'}>
              {running ? t(locale, 'online') : t(locale, 'closed')}
              {account.poppedOut ? ` · ${t(locale, 'poppedOut')}` : ''}
            </span>
            {running && compact ? (
              <AccountMetricLabels accountId={account.id} locale={locale} />
            ) : null}
          </span>
        </span>
      </button>
      <Dropdown isOpen={menuOpen} onOpenChange={setMenu}>
        <Button isIconOnly size="sm" variant="ghost" aria-label={account.name} className="text-muted">
          <EllipsisVertical className="size-4" />
        </Button>
        <Dropdown.Popover placement="bottom end" className="w-48">
          <div className="flex justify-center gap-1.5 px-2 pt-3.5 pb-1.5" aria-label={t(locale, 'recolor')}>
            {ACCOUNT_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                title={color}
                aria-label={color}
                className={`size-4 cursor-pointer rounded-full transition-transform hover:scale-110 ${account.color === color ? 'ring-1 ring-ink ring-offset-1 ring-offset-overlay' : ''}`}
                style={{ background: color }}
                onClick={() => void dispatch({ type: 'account/recolor', id: account.id, color })}
              />
            ))}
          </div>
          <Dropdown.Menu
            onAction={(key) => {
              const id = String(key)
              if (id === 'toggle') {
                void dispatch({
                  type: 'account/setStatus',
                  id: account.id,
                  status: running ? 'closed' : 'running'
                })
              }
              if (id === 'rename') {
                useAppStore.getState().setDialog({ id: 'account-rename', accountId: account.id })
              }
              if (id === 'pop') {
                void dispatch({ type: 'account/setPoppedOut', id: account.id, poppedOut: !account.poppedOut })
              }
              if (id === 'clear') {
                useAppStore.getState().setDialog({
                  id: 'confirm',
                  title: t(locale, 'clearSession'),
                  body: t(locale, 'confirmClearSession'),
                  command: { type: 'clear-session', accountId: account.id }
                })
              }
              if (id === 'delete') {
                useAppStore.getState().setDialog({
                  id: 'confirm',
                  title: t(locale, 'deleteAccount'),
                  body: t(locale, 'confirmDeleteAccount'),
                  danger: true,
                  command: { type: 'workspace', action: { type: 'account/delete', id: account.id } }
                })
              }
            }}
          >
            <Dropdown.Item
              id="toggle"
              textValue={t(locale, running ? 'stopAccount' : 'startAccount')}
            >
              <Label>{t(locale, running ? 'stopAccount' : 'startAccount')}</Label>
            </Dropdown.Item>
            <Dropdown.Item id="rename" textValue={t(locale, 'renameAccount')}>
              <Label>{t(locale, 'renameAccount')}</Label>
            </Dropdown.Item>
            <Dropdown.Item id="pop" textValue={t(locale, 'popOut')}>
              <Label>{account.poppedOut ? t(locale, 'popIn') : t(locale, 'popOut')}</Label>
            </Dropdown.Item>
            <Dropdown.Item id="clear" textValue={t(locale, 'clearSession')}>
              <Label>{t(locale, 'clearSession')}</Label>
            </Dropdown.Item>
            <Dropdown.Item id="delete" textValue={t(locale, 'deleteAccount')} variant="danger">
              <Label>{t(locale, 'deleteAccount')}</Label>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </div>
  )
}

function AccountBubble({ account, active }: { account: Account; active: boolean }) {
  const running = account.status === 'running'
  return (
    <button
      type="button"
      title={account.name}
      aria-label={account.name}
      aria-current={active ? 'true' : undefined}
      className="relative flex size-7 shrink-0 items-center justify-center"
      onClick={() => void dispatch({ type: 'account/activate', id: account.id })}
      onDoubleClick={() =>
        void dispatch({
          type: 'account/setStatus',
          id: account.id,
          status: running ? 'closed' : 'running'
        })
      }
    >
      <span
        className={`size-5 rounded-full ${
          active ? 'ring-1 ring-ink ring-offset-1 ring-offset-canvas' : 'opacity-80 hover:opacity-100'
        }`}
        style={{ background: account.color }}
      />
      {running ? (
        <span className="absolute right-0.5 bottom-0.5 size-1.5 rounded-full bg-signal ring-1 ring-canvas" />
      ) : null}
    </button>
  )
}

export function Sidebar() {
  const snapshot = useAppStore((state) => state.snapshot)
  const page = useAppStore(state => state.page)
  const hubOpen = page !== 'game'
  const collapsed = useAppStore((state) => state.sidebarCollapsed)
  const locale = snapshot.locale
  const tabs = visibleTabs(snapshot)
  const tab = hubOpen ? null : tabs.find((item) => item.id === snapshot.activeTabId) ?? null
  const accounts = tab ? accountsForTab(snapshot, tab.id) : []
  const compact = useAppStore(state => state.compactMetrics)
  const activeCount = accounts.filter(account => account.status === 'running').length

  if (collapsed) {
    return (
      <aside className="relative z-20 flex w-11 shrink-0 flex-col items-center border-r border-hairline bg-canvas py-2">
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={t(locale, 'expandSidebar')}
          className="mb-2 text-muted"
          onPress={() => useAppStore.getState().setSidebarCollapsed(false)}
        >
          <PanelLeftOpen className="size-4" />
        </Button>
        <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-0.5 overflow-y-auto overflow-x-hidden py-1">
          {accounts.map((account) => (
            <AccountBubble
              key={account.id}
              account={account}
              active={tab?.activeAccountId === account.id}
            />
          ))}
        </div>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={t(locale, 'addAccount')}
          className="mt-2 text-muted"
          isDisabled={!tab}
          onPress={() => useAppStore.getState().setDialog({ id: 'account-create' })}
        >
          <Plus className="size-4" />
        </Button>
      </aside>
    )
  }

  return (
    <aside className="relative z-20 flex w-60 shrink-0 flex-col border-r border-hairline bg-canvas">
      <div className="flex items-center gap-2 px-3 py-3">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{hubOpen ? (page === 'performance' ? performanceText(locale,'title') : page === 'mods' ? extensionText(locale,'title') : hubText(locale,'title')) : tab ? tab.name : t(locale, 'appName')}</p>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={t(locale, 'collapseSidebar')}
          className="text-muted"
          onPress={() => useAppStore.getState().setSidebarCollapsed(true)}
        >
          <PanelLeftClose className="size-4" />
        </Button>
      </div>
      {compact && tab && activeCount > 0 && <TabSummary id={tab.id} running={activeCount} locale={locale} />}
      <div className="min-h-0 flex-1 space-y-1 overflow-auto px-2 pb-2">
        {hubOpen ? <div className="px-2 py-3 text-xs text-muted"><p>{page==='performance'?performanceText(locale,'subtitle'):hubText(locale,'noAccount')}</p><p className="mt-2">{hubText(locale,'background')}</p></div> : null}
        {accounts.map((account) => (
          <AccountRow key={account.id} account={account} active={tab?.activeAccountId === account.id} />
        ))}
      </div>
      <div className="flex flex-col gap-2 border-t border-hairline p-3">
        <Button
          size="sm"
          variant="secondary"
          className="w-full"
          isDisabled={!tab}
          onPress={() => useAppStore.getState().setDialog({ id: 'account-create' })}
        >
          <Plus className="size-4" />
          {t(locale, 'addAccount')}
        </Button>
        <div className="flex justify-center gap-2">
          <FooterIcon
            label={t(locale, 'startAll')}
            disabled={!tab}
            onPress={() => {
              if (!tab) {
                return
              }
              for (const account of accounts) {
                if (account.status === 'closed') {
                  void dispatch({ type: 'account/setStatus', id: account.id, status: 'running' })
                }
              }
            }}
          >
            <Play className="size-4" />
          </FooterIcon>
          <FooterIcon
            label={t(locale, 'stopTab')}
            disabled={!tab}
            onPress={() => {
              if (!tab) {
                return
              }
              void dispatch({ type: 'account/stopTab', tabId: tab.id })
            }}
          >
            <Square className="size-4" />
          </FooterIcon>
          <FooterIcon
            label={t(locale, 'stopFarm')}
            onPress={() => {
              void dispatch({ type: 'account/stopFarm' })
            }}
          >
            <CircleStop className="size-4" />
          </FooterIcon>
          <FooterIcon
            label={t(locale, 'restoreLastSet')}
            onPress={() => {
              void dispatch({ type: 'account/restoreLastSet' })
            }}
          >
            <RotateCcw className="size-4" />
          </FooterIcon>
        </div>
      </div>
    </aside>
  )
}
