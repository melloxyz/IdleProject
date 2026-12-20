import { useState, useRef } from 'react'
import { Button, Input, Label, TextField } from '@heroui/react'
import { t } from '@shared/i18n'
import type { WhatsNew } from '@shared/updateStatus'
import { isWebUrl } from '@shared/security'
import { hubText } from '@shared/catalog/hubView'
import type { CatalogEntry } from '@shared/catalog/types'
import { matchCatalogTabs } from '@shared/catalog/matching'
import { validateCatalogLaunch } from '@shared/catalog/launch'
import { tabById } from '@shared/workspace'
import { tabRemovalAction } from '@shared/tabRemoval'
import { dispatch, runDialogCommand, useAppStore } from '../store'
import { SettingsModal } from './Settings'
import { SupportModal } from './SupportModal'
import { ShellModal } from './ShellModal'

function WhatsNewModal({ notice, onClose }: { notice: WhatsNew; onClose: () => void }) {
  const locale = useAppStore(state => state.snapshot.locale)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const busy = useRef(false)
  const confirm = async () => {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setFailed(false)
    try {
      if (!await window.idleproject.ackWhatsNew()) throw new Error('Unable to acknowledge release')
      onClose()
    } catch {
      busy.current = false
      setPending(false)
      setFailed(true)
    }
  }
  return <ShellModal title={t(locale, 'whatsNewTitle') + ' · v' + notice.version}
    className="sm:max-w-[480px]"
    onClose={() => { if (!busy.current) onClose() }}
    keyboardDismissDisabled={pending}
    footer={<Button variant="primary" isDisabled={pending} onPress={() => void confirm()}>{t(locale, 'whatsNewContinue')}</Button>}>
    <pre data-testid="whats-new-notes" className="max-h-[45vh] overflow-auto whitespace-pre-wrap break-words font-sans text-sm">{notice.notes}</pre>
    {failed ? <p role="alert" className="text-sm text-danger">{t(locale, 'whatsNewSaveError')}</p> : null}
  </ShellModal>
}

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

  if (dialog.id === 'whats-new') return <WhatsNewModal notice={dialog.notice} onClose={close} />

  if (dialog.id === 'settings') {
    return <SettingsModal onClose={close} tab={dialog.tab} />
  }

  if (dialog.id === 'support') {
    const returnFocus = dialog.returnFocus
    const closeSupport = () => {
      close()
      // The controlled modal has no colocated trigger. Restore focus after its
      // overlay/focus scope unmounts, without moving focus into another dialog.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (useAppStore.getState().dialog.id !== 'none') return
        const fallback = document.getElementById('support-trigger')
        const target = returnFocus?.isConnected && !returnFocus.closest('[role=dialog]') && !returnFocus.matches(':disabled,[aria-disabled=true]') ? returnFocus : fallback
        target?.focus({ preventScroll: true })
      }))
    }
    return <SupportModal onClose={closeSupport} context={dialog.context} />
  }

  if (dialog.id === 'tab-create') {
    return <TabModal onClose={close} />
  }

  if (dialog.id === 'tab-remove') {
    return <TabRemovalModal key={dialog.tabId} tabId={dialog.tabId} onClose={close}/>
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

  if (dialog.id === 'catalog-open') {
    return <CatalogOpenModal key={dialog.entry.id} entry={dialog.entry} revision={dialog.revision} onClose={close}/>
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

function TabRemovalModal({tabId,onClose}:{tabId:string;onClose:()=>void}) {
  const snapshot=useAppStore(s=>s.snapshot),locale=snapshot.locale
  const tab=tabById(snapshot,tabId)
  const count=Object.values(snapshot.accounts).filter(a=>a.tabId===tabId).length
  const [pending,setPending]=useState(false),[failed,setFailed]=useState(false)
  const busy=useRef(false)
  const close=()=>{if(!busy.current)onClose()}
  const submit=async()=>{
    if(busy.current||!tab)return
    busy.current=true;setPending(true);setFailed(false)
    try{await dispatch(tabRemovalAction(tabId));onClose()}
    catch{setFailed(true);busy.current=false;setPending(false)}
  }
  return <ShellModal title={t(locale,'removeGameTab')} onClose={close} keyboardDismissDisabled={pending} footer={<>
    <Button variant="secondary" isDisabled={pending} onPress={close}>{t(locale,'cancel')}</Button>
    <Button variant="danger" isDisabled={pending||!tab} onPress={()=>void submit()}>{t(locale,'removeGameTab')}</Button>
  </>}>
    <div className="flex flex-col gap-3">
      <p className="break-words font-semibold">{tab?.name??''}</p>
      <p className="text-sm text-muted">{t(locale,'removeGameTabBody')}</p>
      <p className="text-sm text-muted">{t(locale,'removeGameTabAccounts')}: {count}</p>
      {failed?<p role="alert" className="text-sm text-danger">{t(locale,'runtimeOperationFailed')}</p>:null}
    </div>
  </ShellModal>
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

function CatalogOpenModal({ entry, revision, onClose }: {
  entry: CatalogEntry; revision: number; onClose: () => void
}) {
  const snapshot=useAppStore(state=>state.snapshot)
  const locale=snapshot.locale
  const h=(key:Parameters<typeof hubText>[1])=>hubText(locale,key)
  const matches=matchCatalogTabs(entry,snapshot.tabs)
  const candidates=[...matches.visible,...matches.archived]
  const [chosen,setChosen]=useState(()=>candidates.length===1?candidates[0]:'')
  const [accountId,setAccountId]=useState('')
  const [pending,setPending]=useState(false)
  const [failed,setFailed]=useState(false)
  const busy=useRef(false)
  const [confirmation]=useState(()=>crypto.randomUUID())
  const tab=candidates.includes(chosen)?snapshot.tabs.find(t=>t.id===chosen):undefined
  const accounts=(tab?.accountOrder??[]).map(id=>snapshot.accounts[id]).filter(a=>a?.tabId===tab?.id)
  const valid=Boolean(tab && (!accountId || accounts.some(a=>a.id===accountId)))
  const close=()=>{if(!busy.current)onClose()}
  const submit=async()=>{
    if(!valid || !tab || busy.current) return
    busy.current=true;setPending(true);setFailed(false)
    try {
      const next=await window.idleproject.launchCatalogGame({id:entry.id,revision,openExisting:true,tabId:tab.id,...(accountId?{accountId}:{})},confirmation)
      const store=useAppStore.getState()
      store.setSnapshot(next);store.setPage('game');store.setDialog({id:'none'})
    } catch {busy.current=false;setPending(false);setFailed(true)}
  }
  return <ShellModal title={h('workspaceTitle')} onClose={close} keyboardDismissDisabled={pending} footer={<>
    <Button variant="secondary" isDisabled={pending} onPress={close}>{t(locale,'cancel')}</Button>
    <Button isDisabled={!valid||pending} onPress={()=>void submit()}>{h('workspaceOpen')}</Button>
  </>}>
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-hairline bg-canvas-soft p-3">
        <h3 className="text-sm font-semibold">{entry.name}</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">{h('workspaceReuseNotice')}</p>
      </div>
      <label className="flex flex-col gap-1 text-sm">{h('workspaceChoose')}
        <select data-existing-tab className="rounded-lg border border-hairline bg-field p-2" value={chosen} onChange={e=>{setChosen(e.target.value);setAccountId('')}} disabled={pending}>
          <option value="" disabled>{h('workspaceChoose')}</option>
          {candidates.map(id=>{const item=snapshot.tabs.find(t=>t.id===id)!;return <option key={id} value={id}>{item.name} ({item.accountOrder.length}){item.archived?' · '+h('launchArchived'):''}</option>})}
        </select>
      </label>
      {tab ? <label className="flex flex-col gap-1 text-sm">{h('workspaceAccount')}
        <select data-existing-account className="rounded-lg border border-hairline bg-field p-2" value={accountId} onChange={e=>setAccountId(e.target.value)} disabled={pending}>
          <option value="">{h('workspaceTabOnly')}</option>
          {accounts.map(a=><option key={a.id} value={a.id}>{a.name} · {h(a.status==='running'?'workspaceRunning':'workspaceClosed')}</option>)}
        </select>
      </label>:null}
      {failed?<p role="alert" className="text-xs text-muted">{h('launchError')}</p>:null}
    </div>
  </ShellModal>
}

function CatalogLaunchModal({ entry, revision, referral, onClose }: {
  entry: CatalogEntry; revision: number; referral: boolean; onClose: () => void
}) {
  const snapshot = useAppStore(state=>state.snapshot)
  const locale = snapshot.locale
  const h = (key: Parameters<typeof hubText>[1]) => hubText(locale,key)
  const matches = matchCatalogTabs(entry,snapshot.tabs)
  const candidates = [...matches.visible,...matches.archived]
  const [chosen,setChosen] = useState(()=>candidates.length===0?'@first':candidates.length===1?candidates[0]:'')
  const [tabName,setTabName] = useState(entry.name)
  const [name,setName] = useState('')
  const [pending,setPending] = useState(false)
  const [failed,setFailed] = useState(false)
  const busy = useRef(false)
  const [confirmation]=useState(()=>crypto.randomUUID())
  const duplicate = chosen==='@new'
  const tabId = candidates.includes(chosen)?chosen:undefined
  const firstTab = chosen==='@first' && candidates.length===0
  const newTab = duplicate || firstTab
  const request = {id:entry.id,name,revision,referral,...(firstTab?{newTabName:tabName,firstTab:true as const}:duplicate?{newTabName:tabName}:tabId?{tabId}:{})}
  const valid = validateCatalogLaunch(request) && (newTab || Boolean(tabId)) && (!newTab || Boolean(tabName.trim()))
  const close = () => { if(!busy.current) onClose() }
  const submit = async () => {
    if(!valid || busy.current) return
    busy.current=true;setPending(true);setFailed(false)
    try {
      const next=await window.idleproject.launchCatalogGame(request,confirmation)
      const store=useAppStore.getState()
      store.setSnapshot(next);store.setPage('game');store.setDialog({id:'none'})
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
      {candidates.length>0 || !firstTab ? <label className="flex flex-col gap-1 text-sm">{h('launchTab')}
        <select data-launch-tab className="rounded-lg border border-hairline bg-field p-2" value={chosen} onChange={e=>setChosen(e.target.value)} disabled={pending}>
          <option value="" disabled>{h('launchTab')}</option>
          {candidates.map(id=>{const tab=snapshot.tabs.find(t=>t.id===id)!;return <option key={id} value={id}>{tab.name} ({tab.accountOrder.length}){tab.archived?' · '+h('launchArchived'):''}</option>})}
          <option value="@new">{h('workspaceDuplicate')}</option>
        </select>
      </label> : null}
      {duplicate?<p className="text-xs text-muted">{h('workspaceDuplicateNotice')}</p>:null}
      <p className="text-xs text-muted">{h('launchNewAccount')}</p>
      <TextField value={name} onChange={setName} autoFocus isDisabled={pending}>
        <Label>{t(locale,'createAccountName')}</Label><Input maxLength={256}/>
      </TextField>
      {newTab?<TextField value={tabName} onChange={setTabName} isDisabled={pending}><Label>{h('workspaceTabName')}</Label><Input maxLength={256}/></TextField>:null}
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
