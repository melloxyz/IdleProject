import { useEffect,useRef,useState } from 'react'
import { companionPanelAccount,type CompanionHud } from '@shared/extensions/companion'
import type { CenterEntry } from '@shared/extensions/center'
import { DASHBOARD_ID } from '@shared/extensions/dynamicDashboard'
import { t } from '@shared/i18n'
import { returnFromAppPage } from '@shared/catalog/appPage'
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
  const hubOpen=useAppStore(s=>s.page!=='game')
  const dialog=useAppStore(s=>s.dialog)
  const [selected,setSelected]=useState<string|null>(null)
  const [extension,setExtension]=useState<CenterEntry|null>(null)
  const [capture,setCapture]=useState<{id:string;digest:string;hud:CompanionHud;at:number}|null>(null)
  const opening=useRef(false),epoch=useRef(0)
  async function openCompanion(accountId:string){
    if(opening.current)return
    setCapture(null)
    if(!selected&&extension?.dashboard?.version===3){
      opening.current=true;const ticket=++epoch.current,digest=extension.digest
      try{
        const r=await window.idleproject.companionCommand({kind:'capture',accountId})
        if(ticket!==epoch.current)return
        if(r.authorized&&r.hud&&r.hud.hunt.status!=='stale')setCapture({id:accountId,digest,hud:r.hud,at:performance.now()})
      }catch{/* fall back to regular panel */}finally{opening.current=false}
      if(ticket!==epoch.current)return
    }
    const s=useAppStore.getState()
    if(s.snapshot.accounts[accountId]?.tabId===s.snapshot.activeTabId&&s.dialog.id==='none'&&s.page==='game')setSelected(accountId)
  }
  useEffect(()=>{
    let active=true,revision=0
    const refresh=async()=>{const ticket=++revision;try{const r=await window.idleproject.extensionCommand({kind:'list'});if(active&&ticket===revision)setExtension(r.entries.find(e=>e.manifest.id===DASHBOARD_ID&&e.compatible&&e.dashboard)??null)}catch{if(active&&ticket===revision)setExtension(null)}}
    void refresh();const off=window.idleproject.onExtensionChanged(()=>{epoch.current++;setCapture(null);void refresh()})
    return()=>{active=false;off()}
  },[])
  const tab=snapshot.tabs.find(t=>t.id===snapshot.activeTabId&&!t.archived)
  const id=extension?companionPanelAccount(selected,selected&&tab?.accountOrder.includes(selected)?snapshot.accounts[selected]:undefined,hubOpen):null
  const shown=id&&dialog.id==='none'
  useEffect(()=>{epoch.current++;setCapture(null)},[snapshot.activeTabId,hubOpen,dialog.id])
  useEffect(()=>{if(selected&&!id)setSelected(null)},[selected,id])
  useEffect(()=>{if(dialog.id!=='none')setSelected(null)},[dialog.id])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (useAppStore.getState().shortcutCapturing) {
        return
      }
      const store = useAppStore.getState()
      if (event.key === 'Escape' && !event.defaultPrevented && store.page!=='game' && store.dialog.id === 'none' && !store.popoverOpen && returnFromAppPage(store.page,store.snapshot.activeTabId,store.snapshot.tabs)!==store.page) { event.preventDefault(); store.setPage(returnFromAppPage(store.page,store.snapshot.activeTabId,store.snapshot.tabs)); return }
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
          <div className="relative min-w-0 flex-1"><Stage extension={extension} companionId={shown?id:null} capture={capture?.id===id&&capture.digest===extension?.digest?capture:null} onCompanion={id=>void openCompanion(id)} onCompanionClose={()=>{setSelected(null);setCapture(null)}} /></div>
        </main>
      </div>
      <StatusBar />
      <Dialogs />
    </div>
  )
}
