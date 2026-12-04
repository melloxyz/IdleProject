import { useEffect,useState } from 'react'
import { companionPanelAccount } from '@shared/extensions/companion'
import { CompanionPanel } from './CompanionPanel'
import { t } from '@shared/i18n'
import { fromDomKeyboardEvent, isChromeCommand, matchShortcut } from '@shared/shortcuts'
import { runChromeShortcut } from '../chromeShortcuts'
import { useAppStore } from '../store'
import { Chrome } from './Chrome'
import { Dialogs } from './Dialogs'
import { Sidebar } from './Sidebar'
import { Stage } from './Stage'
import { StatusBar } from './StatusBar'

export function Shell() {
  const snapshot = useAppStore((state) => state.snapshot)
  const hubOpen=useAppStore(s=>s.hubOpen)
  const dialog=useAppStore(s=>s.dialog)
  const [selected,setSelected]=useState<string|null>(null)
  const [pinned,setPinned]=useState(false)
  const tab=snapshot.tabs.find(t=>t.id===snapshot.activeTabId&&!t.archived)
  const id=companionPanelAccount(selected,selected&&tab?.accountOrder.includes(selected)?snapshot.accounts[selected]:undefined,hubOpen)
  const shown=id&&dialog.id==='none'
  useEffect(()=>{if(selected&&!id)setSelected(null)},[selected,id])
  useEffect(()=>{if(dialog.id!=='none')setSelected(null)},[dialog.id])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (useAppStore.getState().shortcutCapturing) {
        return
      }
      const store = useAppStore.getState()
      if (event.key === 'Escape' && !event.defaultPrevented && store.hubOpen && store.dialog.id === 'none' && !store.popoverOpen && store.snapshot.tabs.some(tab => !tab.archived)) { event.preventDefault(); store.setHubOpen(false); return }
      if(event.key==='Escape'&&shown&&!event.defaultPrevented&&store.dialog.id==='none'){event.preventDefault();setSelected(null);return}
      if (event.defaultPrevented || store.dialog.id !== 'none') return
      const command = matchShortcut(fromDomKeyboardEvent(event), snapshot.shortcuts, 'chrome')
      if (!isChromeCommand(command)) {
        return
      }
      event.preventDefault()
      runChromeShortcut(command, {
        snapshot,
        key: event.key,
        shiftKey: event.shiftKey
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [snapshot,shown])

  return (
    <div className="flex h-full flex-col bg-canvas text-foreground">
      <Chrome />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="relative flex min-w-0 flex-1" aria-label={t(snapshot.locale, 'appName')}>
          <div className="relative min-w-0 flex-1"><Stage companionOverlay={Boolean(shown&&!pinned)} onCompanion={id=>{setSelected(id);setPinned(false)}} /></div>
          {shown?<div className={pinned?'w-[min(340px,40%)] shrink-0 p-1':'absolute inset-y-2 right-2 z-20 w-[min(340px,calc(100%_-_16px))]'}><CompanionPanel key={id} accountId={id} pinned={pinned} onPin={()=>setPinned(value=>!value)} onClose={()=>setSelected(null)}/></div>:null}
        </main>
      </div>
      <StatusBar />
      <Dialogs />
    </div>
  )
}
