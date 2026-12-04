import { useEffect,useState } from 'react'
import { companionPanelAccount } from '@shared/extensions/companion'
import type { CenterEntry } from '@shared/extensions/center'
import { DASHBOARD_ID } from '@shared/extensions/dynamicDashboard'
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
  const [extension,setExtension]=useState<CenterEntry|null>(null)
  useEffect(()=>{
    let active=true,revision=0
    const refresh=async()=>{const ticket=++revision;try{const r=await window.idleproject.extensionCommand({kind:'list'});if(active&&ticket===revision)setExtension(r.entries.find(e=>e.manifest.id===DASHBOARD_ID&&e.compatible&&e.dashboard)??null)}catch{if(active&&ticket===revision)setExtension(null)}}
    void refresh();const off=window.idleproject.onExtensionChanged(()=>void refresh())
    return()=>{active=false;off()}
  },[])
  const tab=snapshot.tabs.find(t=>t.id===snapshot.activeTabId&&!t.archived)
  const id=extension?companionPanelAccount(selected,selected&&tab?.accountOrder.includes(selected)?snapshot.accounts[selected]:undefined,hubOpen):null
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
          <div className="relative min-w-0 flex-1"><Stage extension={extension} companionId={shown?id:null} onCompanion={setSelected} onCompanionClose={()=>setSelected(null)} /></div>
        </main>
      </div>
      <StatusBar />
      <Dialogs />
    </div>
  )
}
