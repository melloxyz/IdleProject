import { useState, useRef } from 'react'
import { Button, Input, Label, TextField } from '@heroui/react'
import { t } from '@shared/i18n'
import { isWebUrl } from '@shared/security'
import { hubText } from '@shared/catalog/hubView'
import type { CatalogEntry } from '@shared/catalog/types'
import { matchCatalogTabs } from '@shared/catalog/matching'
import { validateCatalogLaunch } from '@shared/catalog/launch'
import { tabById } from '@shared/workspace'
import { dispatch, runDialogCommand, useAppStore } from '../store'
import { SettingsModal } from './Settings'
import { ShellModal } from './ShellModal'

export function Dialogs() {
  const dialog = useAppStore((state) => state.dialog)
  const snapshot = useAppStore((state) => state.snapshot)
  const locale = snapshot.locale
  const close = () => useAppStore.getState().setDialog({ id: 'none' })

  if (dialog.id === 'none') {
    return null
  }

  if (dialog.id === 'confirm') {
    return (
      <ShellModal
        title={dialog.title}
        onClose={close}
        footer={
          <>
            <Button variant="secondary" onPress={close}>
              {t(locale, 'cancel')}
            </Button>
            <Button
              variant={dialog.danger ? 'danger' : 'primary'}
              onPress={() => {
                void runDialogCommand(dialog.command).then(close)
              }}
            >
              {t(locale, 'confirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">{dialog.body}</p>
      </ShellModal>
    )
  }

  if (dialog.id === 'settings') {
    return <SettingsModal onClose={close} tab={dialog.tab} />
  }

  if (dialog.id === 'tab-create') {
    return <TabModal onClose={close} />
  }

  if (dialog.id === 'tab-rename') {
    const tab = tabById(snapshot, dialog.tabId)
    return (
      <PromptModal
        title={t(locale, 'renameTab')}
        label={t(locale, 'createTabName')}
        initial={tab?.name ?? ''}
        submitLabel={t(locale, 'save')}
        onClose={close}
        onSubmit={(name) => {
          if (tab) {
            void dispatch({ type: 'tab/rename', id: tab.id, name })
          }
          close()
        }}
      />
    )
  }

  if (dialog.id === 'catalog-launch') {
    return <CatalogLaunchModal key={dialog.entry.id+':'+dialog.referral} entry={dialog.entry} revision={dialog.revision} referral={dialog.referral} onClose={close}/>
  }

  if (dialog.id === 'account-create') {
    return <AccountModal onClose={close} />
  }

  if (dialog.id === 'account-rename') {
    const account = snapshot.accounts[dialog.accountId]
    return (
      <PromptModal
        title={t(locale, 'renameAccount')}
        label={t(locale, 'createAccountName')}
        initial={account?.name ?? ''}
        submitLabel={t(locale, 'save')}
        onClose={close}
        onSubmit={(name) => {
          if (account) {
            void dispatch({ type: 'account/rename', id: account.id, name })
          }
          close()
        }}
      />
    )
  }

  return null
}

function PromptModal({
  title,
  label,
  initial,
  submitLabel,
  onClose,
  onSubmit
}: {
  title: string
  label: string
  initial: string
  submitLabel: string
  onClose: () => void
  onSubmit: (value: string) => void
}) {
  const [value, setValue] = useState(initial)
  const locale = useAppStore((state) => state.snapshot.locale)
  return (
    <ShellModal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            {t(locale, 'cancel')}
          </Button>
          <Button onPress={() => onSubmit(value)}>{submitLabel}</Button>
        </>
      }
    >
      <TextField value={value} onChange={setValue} autoFocus>
        <Label>{label}</Label>
        <Input />
      </TextField>
    </ShellModal>
  )
}

function TabModal({ onClose }: { onClose: () => void }) {
  const locale = useAppStore((state) => state.snapshot.locale)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const valid = isWebUrl(url, true)
  return (
    <ShellModal
      title={t(locale, 'createTabTitle')}
      onClose={onClose}
      className="sm:max-w-[440px]"
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            {t(locale, 'cancel')}
          </Button>
          <Button
            isDisabled={!valid || pending}
            onPress={() => {
              setPending(true); setFailed(false)
              void dispatch({ type: 'tab/create', name, baseUrl: url }).then(onClose).catch(() => {setFailed(true);setPending(false)})
            }}
          >
            {t(locale, 'create')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <TextField value={name} onChange={setName}>
          <Label>{t(locale, 'createTabName')}</Label>
          <Input placeholder={hubText(locale,'namePlaceholder')} />
        </TextField>
        <TextField value={url} onChange={setUrl} isInvalid={url.length > 0 && !valid}>
          <Label>{t(locale, 'createTabUrl')}</Label>
          <Input placeholder={t(locale, 'urlPlaceholder')} />
        </TextField>
        {failed ? <p role="alert" className="text-sm text-muted">{t(locale,'runtimeOperationFailed')}</p> : null}
      </div>
    </ShellModal>
  )
}

function CatalogLaunchModal({ entry, revision, referral, onClose }: {
  entry: CatalogEntry; revision: number; referral: boolean; onClose: () => void
}) {
  const snapshot = useAppStore(state=>state.snapshot)
  const locale = snapshot.locale
  const h = (key: Parameters<typeof hubText>[1]) => hubText(locale,key)
  const matches = matchCatalogTabs(entry,snapshot.tabs)
  const candidates = [...matches.visible,...matches.archived]
  const [chosen,setChosen] = useState('')
  const [name,setName] = useState('')
  const [pending,setPending] = useState(false)
  const [failed,setFailed] = useState(false)
  const busy = useRef(false)
  const tabId = candidates.length===1 ? candidates[0] : candidates.includes(chosen)?chosen:undefined
  const request = {id:entry.id,name,revision,referral,...(tabId?{tabId}:{})}
  const valid = validateCatalogLaunch(request) && (candidates.length<=1 || Boolean(tabId))
  const close = () => { if(!busy.current) onClose() }
  const submit = async () => {
    if(!valid || busy.current) return
    busy.current=true;setPending(true);setFailed(false)
    try {
      const next=await window.idleproject.launchCatalogGame(request)
      const store=useAppStore.getState()
      store.setSnapshot(next);store.setHubOpen(false);store.setDialog({id:'none'})
    } catch {
      busy.current=false;setPending(false);setFailed(true)
    }
  }
  return <ShellModal title={h('launchTitle')} onClose={close} keyboardDismissDisabled={pending} footer={<>
    <Button variant="secondary" isDisabled={pending} onPress={close}>{t(locale,'cancel')}</Button>
    <Button isDisabled={!valid||pending} onPress={()=>void submit()}>{h('launchConfirm')}</Button>
  </>}>
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-hairline bg-canvas-soft p-3">
        <h3 className="text-sm font-semibold">{entry.name}</h3>
        <p className="mt-1 text-xs text-muted">{h('launchNotice')}</p>
        <p className="mt-2 text-xs leading-relaxed text-muted">{h(referral?'launchReferral':'launchOfficial')}</p>
        <p data-launch-url className="mt-1 break-all text-[11px] select-text text-muted">{referral?entry.referral?.url:entry.canonicalUrl}</p>
      </div>
      {candidates.length>1 ? <label className="flex flex-col gap-1 text-sm">{h('launchTab')}
        <select className="rounded-lg border border-hairline bg-field p-2" value={chosen} onChange={e=>setChosen(e.target.value)} disabled={pending}>
          <option value="" disabled>{h('launchTab')}</option>
          {candidates.map(id=>{const tab=snapshot.tabs.find(t=>t.id===id)!;return <option key={id} value={id}>{tab.name} ({tab.accountOrder.length}){tab.archived?' · '+h('launchArchived'):''}</option>})}
        </select>
      </label> : null}
      <p className="text-xs text-muted">{h('launchNewAccount')}</p>
      <TextField value={name} onChange={setName} autoFocus isDisabled={pending}>
        <Label>{t(locale,'createAccountName')}</Label><Input maxLength={256}/>
      </TextField>
      {failed ? <p role="alert" className="text-xs text-muted">{h('launchError')}</p> : null}
    </div>
  </ShellModal>
}

function AccountModal({ onClose }: { onClose: () => void }) {
  const snapshot = useAppStore((state) => state.snapshot)
  const locale = snapshot.locale
  const [name, setName] = useState('')
  const tabId = snapshot.activeTabId
  return (
    <ShellModal
      title={t(locale, 'createAccountTitle')}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            {t(locale, 'cancel')}
          </Button>
          <Button
            isDisabled={!tabId}
            onPress={() => {
              if (!tabId) {
                return
              }
              void dispatch({ type: 'account/create', tabId, name })
              onClose()
            }}
          >
            {t(locale, 'create')}
          </Button>
        </>
      }
    >
      <TextField value={name} onChange={setName} autoFocus>
        <Label>{t(locale, 'createAccountName')}</Label>
        <Input />
      </TextField>
    </ShellModal>
  )
}
