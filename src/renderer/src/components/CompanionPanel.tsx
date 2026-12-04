import { useEffect,useRef,useState } from 'react'
import { Button } from '@heroui/react'
import { Gamepad2,RefreshCw,LayoutDashboard,Crosshair,Backpack,Store,ChevronRight,SlidersHorizontal,FlaskConical } from 'lucide-react'
import { companionText,type CompanionCommand,type CompanionResult,type CompanionHud } from '@shared/extensions/companion'
import { chromeAriaLocale } from '@shared/i18n'
import { useAppStore } from '../store'
import { HuntDashboard } from './HuntDashboard'
import {NativeAutomationPanel} from './NativeAutomationPanel'
import {RuleSimulatorPanel} from './RuleSimulatorPanel'
import {simulatorText} from '@shared/extensions/simulatorText'
import {nativeAutomationText,type NativeAutomationKey,type AutomationOutcome} from '@shared/extensions/nativeAutomation'
import { InventoryMarket } from './InventoryMarket'
import { demoHud } from './companionDemo'
import { HUNT_SAMPLE_TTL_MS,huntSampleFresh } from '@shared/extensions/hunt'
import { huntText } from '@shared/extensions/huntText'
import type { CenterEntry } from '@shared/extensions/center'
import type { RefreshMs } from '@shared/extensions/dynamicDashboard'
import { liveText } from '@shared/extensions/liveText'
import { companionSections,companionLayoutText,type CompanionSection } from '@shared/extensions/companionLayout'

export function CompanionPanel({extension,accountId,onClose,capture}:{extension:CenterEntry;capture:{hud:CompanionHud;at:number}|null;accountId:string;onClose:()=>void}){
  const snapshot=useAppStore(s=>s.snapshot),locale=snapshot.locale
  const t=(key:Parameters<typeof companionText>[1])=>companionText(locale,key)
  const [result,setResult]=useState<CompanionResult|null>(null)
  const [busy,setBusy]=useState(false)
  const [automationOutcome,setAutomationOutcome]=useState<AutomationOutcome|undefined>(undefined)
  const [demo,setDemo]=useState(false)
  const [expired,setExpired]=useState(false)
  const [paused,setPaused]=useState(false)
  const [section,setSection]=useState<CompanionSection>('dashboard')
  const [captured,setCaptured]=useState(capture)
  useEffect(()=>{
    if(!captured)return
    const delay=Math.max(0,HUNT_SAMPLE_TTL_MS-(performance.now()-captured.at))
    const timer=setTimeout(()=>setCaptured(null),delay)
    return()=>clearTimeout(timer)
  },[captured])
  const lastAttempt=useRef(-Infinity)
  const sampleAt=useRef<number|null>(null)
  const active=useRef(false),pending=useRef(false),revision=useRef(0),dirty=useRef<'open'|'status'|null>(null)
  const closeRef=useRef<HTMLButtonElement>(null)
  async function run(kind:CompanionCommand['kind'],interval?:RefreshMs,change?:{key:NativeAutomationKey;desired:boolean;expected:boolean}){
    if(kind==='automationSet'&&!change)return
    if(kind==='disable')setCaptured(null)
    if(pending.current){if(kind==='open')dirty.current='open';return}
    pending.current=true;setBusy(true)
    if(kind==='automationSet'||kind==='open'||kind==='disable')setAutomationOutcome(undefined)
    const ticket=revision.current
    if(kind==='read')lastAttempt.current=performance.now()
    else if(kind==='enable'||kind==='disable'||kind==='open'){setDemo(false);setResult(null);sampleAt.current=null;setExpired(false)}
    try{const next=await window.idleproject.companionCommand(kind==='automationSet'?{kind,accountId,...change!}:kind==='interval'?{kind,accountId,interval:interval??5000}:{kind,accountId});if(active.current&&revision.current===ticket){if(kind==='automationSet'){setAutomationOutcome(next.automationOutcome??'uncertain');lastAttempt.current=-Infinity}sampleAt.current=next.hud?performance.now():null;if(!next.authorized||next.hud?.hunt.status==='stale')setCaptured(null);setExpired(false);setResult(next)}}
    catch{if(active.current&&revision.current===ticket){if(kind==='automationSet')setAutomationOutcome('uncertain');setCaptured(null);setResult({status:'unavailable',authorized:false,hud:null})}}
    finally{pending.current=false;if(active.current){setBusy(false);if(dirty.current){const next=dirty.current;dirty.current=null;void run(next)}}}
  }
  useEffect(()=>{
    active.current=true
    void run('open')
    closeRef.current?.focus()
    const off=window.idleproject.onExtensionChanged(()=>{
      revision.current++;setAutomationOutcome(undefined);setCaptured(null);setResult(null);sampleAt.current=null;setExpired(false);setDemo(false)
      if(pending.current){dirty.current??='status'}else void run('status')
    })
    return()=>{active.current=false;revision.current++;off();void window.idleproject.companionCommand({kind:'close',accountId}).catch(()=>undefined)}
  },[])
  useEffect(()=>{
    if(!result?.hud||sampleAt.current===null)return
    const received=sampleAt.current
    const expire=()=>{if(sampleAt.current===received&&!huntSampleFresh(received,performance.now())){setExpired(true);setResult(previous=>previous?{...previous,hud:null}:null)}}
    const timer=setTimeout(expire,HUNT_SAMPLE_TTL_MS+10)
    document.addEventListener('visibilitychange',expire)
    window.addEventListener('focus',expire)
    return()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',expire);window.removeEventListener('focus',expire)}
  },[result])
  const interval=result?.interval??5000
  const auto=!!result?.live&&result.authorized&&!paused&&section!=='simulator'
  useEffect(()=>{
    if(!auto)return
    // Main independently enforces window visibility. Resume on focus/visibility,
    // and retain the schedule across temporary unavailable samples.
    let timer:ReturnType<typeof setTimeout>
    const refresh=()=>{
      clearTimeout(timer)
      if(active.current&&!pending.current&&performance.now()-lastAttempt.current>=interval)void run('read')
      timer=setTimeout(refresh,Math.max(100,Math.min(interval+25,interval+25-(performance.now()-lastAttempt.current))))
    }
    timer=setTimeout(refresh,100)
    window.addEventListener('focus',refresh)
    document.addEventListener('visibilitychange',refresh)
    return()=>{clearTimeout(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)}
  },[auto,interval])
  const canDemo=!!result&&!result.authorized&&(result.status==='preview'||result.status==='locked'||result.status==='unavailable')
  const showingDemo=demo&&canDemo
  const hud=showingDemo?demoHud:expired?null:result?.hud
  const fmt=(value:number|null|undefined)=>value==null?'—':new Intl.NumberFormat(chromeAriaLocale(locale)).format(value)
  const pct=hud?.xp?Math.min(100,hud.xp.current/hud.xp.required*100):0
  const sections=companionSections(extension.dashboard?.version??1)
  const icons={dashboard:LayoutDashboard,hunt:Crosshair,inventory:Backpack,market:Store,automation:SlidersHorizontal,simulator:FlaskConical}
  const layout=(key:Parameters<typeof companionLayoutText>[1])=>companionLayoutText(locale,key)
  const overview=section==='dashboard',huntVisible=overview||section==='hunt'
  const itemTypes=showingDemo?2:hud?.inventory?.status==='partial'||hud?.inventory?.status==='empty'?hud.inventory.rows.length:null
  return <aside data-testid="companion-panel" data-account={accountId} aria-label={t('title')} aria-busy={busy} className="flex h-full w-full min-h-0 flex-col overflow-hidden rounded-lg border border-default-200 bg-canvas text-foreground shadow-lg">
    <header className="shrink-0 border-b border-default-200 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{extension.manifest.name[locale]??extension.manifest.name.en} <span className="text-xs font-normal text-muted">v{extension.manifest.version}</span></h2>
          <p className="truncate text-xs text-muted" title={snapshot.accounts[accountId]?.name}>{snapshot.accounts[accountId]?.name} · {(extension.dashboard?.version??0)>=8?nativeAutomationText(locale,'controlConsent'):t('scope')}</p>
        </div>
        <button ref={closeRef} type="button" data-companion-action="return" className="flex shrink-0 items-center gap-1.5 rounded-md border border-default-200 px-2.5 py-1.5 text-xs hover:bg-default-100 focus-visible:outline focus-visible:outline-2" onClick={onClose}><Gamepad2 className="size-4"/>{t('returnToGame')}</button>
      </div>
      <nav aria-label={layout('navigation')} className="mt-2 flex gap-1 overflow-x-auto">
        {sections.map(key=>{const Icon=icons[key];return <button key={key} type="button" data-companion-section={key} aria-pressed={section===key} onClick={()=>setSection(key)} className={'flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium focus-visible:outline focus-visible:outline-2 '+(section===key?'bg-default-200 text-foreground':'text-muted hover:bg-default-100')}><Icon className="size-3.5"/>{layout(key)}</button>})}
      </nav>
    </header>
    <div data-testid="companion-content" className="min-h-0 flex-1 overflow-y-auto p-3">
      <div className={overview?'grid grid-cols-[repeat(auto-fit,minmax(min(100%,128px),1fr))] gap-2':'hidden'}>
        <div className="rounded-lg border border-default-200 bg-canvas-soft p-2.5"><p className="text-xs text-muted">{t('level')}</p><p className="mt-1 text-xl font-semibold tabular-nums" data-companion-value="level">{fmt(hud?.level)}</p></div>
        <div className="rounded-lg border border-default-200 bg-canvas-soft p-2.5"><p className="text-xs text-muted">{t('gold')}</p><p className="mt-1 break-words text-xl font-semibold tabular-nums" data-companion-value="gold">{fmt(hud?.gold)}</p></div>
        <div className="rounded-lg border border-default-200 bg-canvas-soft p-2.5"><p className="text-xs text-muted">{t('xp')}</p><p className="mt-1 text-sm font-semibold tabular-nums" data-companion-value="xp">{hud?.xp?fmt(hud.xp.current)+' / '+fmt(hud.xp.required):'—'}</p><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-default-200" role={hud?.xp?'progressbar':undefined} aria-label={hud?.xp?t('xp'):undefined} aria-valuenow={hud?.xp?Math.round(pct):undefined}><div className="h-full bg-blue-500" style={{width:pct+'%'}}/></div></div>
      </div>
      <div className={huntVisible?(overview?'mt-3':''):'hidden'}>
        <HuntDashboard hunt={hud?.hunt??null} locale={locale} metrics={extension.dashboard?.metrics??[]} demo={showingDemo} expired={expired} compact={overview}/>
      </div>
      {sections.includes('inventory')?<div className={overview?'mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-2':'hidden'}>
        <button type="button" onClick={()=>setSection('inventory')} className="flex items-center gap-3 rounded-lg border border-default-200 p-2.5 text-left hover:bg-default-100"><Backpack className="size-5 shrink-0 text-muted"/><div className="min-w-0 flex-1"><p className="text-xs font-medium">{layout('inventory')}</p><p className="text-lg font-semibold tabular-nums">{fmt(itemTypes)}</p><p className="text-xs text-muted">{layout('items')}</p></div><ChevronRight className="size-4 shrink-0 text-muted"/></button>
        <button type="button" onClick={()=>setSection('market')} className="flex items-center gap-3 rounded-lg border border-default-200 p-2.5 text-left hover:bg-default-100"><Store className="size-5 shrink-0 text-muted"/><div className="min-w-0 flex-1"><p className="text-xs font-medium">{layout('market')}</p><p className="text-xs text-muted">{extension.dashboard?.version===4?layout('marketPending'):layout('details')}</p></div><ChevronRight className="size-4 shrink-0 text-muted"/></button>
      </div>:null}
      {extension.dashboard&&extension.dashboard.version>=2?<div className={section==='inventory'||section==='market'?'h-full min-h-0':'hidden'}><InventoryMarket section={section==='market'?'market':'inventory'} automatic={extension.dashboard.version>=4} automaticMarket={extension.dashboard.version>=5} catalogEnabled={extension.dashboard.version>=6} hud={hud} capture={result?.authorized&&captured&&huntSampleFresh(captured.at,performance.now())?captured.hud:null} locale={locale} demo={showingDemo}/></div>:null}
      {(extension.dashboard?.version??0)>=7&&section==='automation'?<NativeAutomationPanel state={showingDemo?null:hud?.automation??null} locale={locale} controls={(extension.dashboard?.version??0)>=8} vip={hud?.automationVip??null} busy={busy||!result?.authorized||paused} outcome={automationOutcome} onChange={(key,desired,expected)=>void run('automationSet',undefined,{key,desired,expected})}/>:null}
      {extension.dashboard?.version===9&&section==='simulator'?<RuleSimulatorPanel locale={locale}/>:null}
    </div>
    {section==='simulator'?<footer className="shrink-0 border-t border-default-200 px-3 py-2 text-xs text-muted">{simulatorText(locale,'offline')}</footer>:<footer className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-default-200 px-3 py-2">
      <p role="status" className="min-w-0 flex-1 text-xs text-muted">{busy&&!hud?t('loading'):showingDemo?huntText(locale,'demoNotice'):expired?huntText(locale,'expired'):!result?t('unavailable'):result.status==='ready'&&!hud?t('waiting'):t(result.status)}</p>
      {canDemo?<Button size="sm" data-companion-action="demo" variant="secondary" onPress={()=>setDemo(value=>!value)}>{huntText(locale,showingDemo?'hideDemo':'demo')}</Button>:null}
      {result?.live&&result.authorized?<><select aria-label={liveText(locale,'frequency')} data-companion-action="interval" value={interval} disabled={busy} className="max-w-full rounded border border-default-200 bg-canvas px-2 py-1 text-xs" onChange={e=>void run('interval',Number(e.target.value)===1000?1000:5000)}>{(extension.dashboard?.intervals??[1000,5000]).map(ms=><option key={ms} value={ms}>{ms===1000?liveText(locale,'fast'):liveText(locale,'economy')}</option>)}</select><Button size="sm" variant="secondary" data-companion-action="pause" onPress={()=>setPaused(value=>!value)}>{liveText(locale,paused?'resume':'pause')}</Button></>:null}
      {result?.live&&!result.authorized&&result.status==='unavailable'?<Button size="sm" variant="secondary" data-companion-action="retry" isDisabled={busy} onPress={()=>void run('open')}>{liveText(locale,'retry')}</Button>:null}
      {result?.status!=='preview'&&result?.authorized?<><Button size="sm" data-companion-action="read" isDisabled={busy} onPress={()=>void run('read')}><RefreshCw className="size-3.5"/>{t('refresh')}</Button><Button size="sm" variant="secondary" data-companion-action="disable" isDisabled={busy} onPress={()=>void run('disable')}>{t('disable')}</Button></>:result?.status==='locked'?<Button size="sm" data-companion-action="enable" isDisabled={busy} onPress={()=>void run('enable')}>{t('enable')}</Button>:null}
    </footer>}
  </aside>
}
