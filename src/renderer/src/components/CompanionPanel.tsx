import { useEffect,useRef,useState } from 'react'
import { Button } from '@heroui/react'
import { Gamepad2,RefreshCw } from 'lucide-react'
import { companionText,type CompanionCommand,type CompanionResult,type CompanionHud } from '@shared/extensions/companion'
import { chromeAriaLocale } from '@shared/i18n'
import { useAppStore } from '../store'
import { HuntDashboard } from './HuntDashboard'
import { InventoryMarket } from './InventoryMarket'
import { demoHud } from './companionDemo'
import { HUNT_SAMPLE_TTL_MS,huntSampleFresh } from '@shared/extensions/hunt'
import { huntText } from '@shared/extensions/huntText'
import type { CenterEntry } from '@shared/extensions/center'
import type { RefreshMs } from '@shared/extensions/dynamicDashboard'
import { liveText } from '@shared/extensions/liveText'

export function CompanionPanel({extension,accountId,onClose,capture}:{extension:CenterEntry;capture:{hud:CompanionHud;at:number}|null;accountId:string;onClose:()=>void}){
  const snapshot=useAppStore(s=>s.snapshot),locale=snapshot.locale
  const t=(key:Parameters<typeof companionText>[1])=>companionText(locale,key)
  const [result,setResult]=useState<CompanionResult|null>(null)
  const [busy,setBusy]=useState(false)
  const [demo,setDemo]=useState(false)
  const [expired,setExpired]=useState(false)
  const [paused,setPaused]=useState(false)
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
  async function run(kind:CompanionCommand['kind'],interval?:RefreshMs){
    if(kind==='disable')setCaptured(null)
    if(pending.current){if(kind==='open')dirty.current='open';return}
    pending.current=true;setBusy(true)
    const ticket=revision.current
    if(kind==='read')lastAttempt.current=performance.now()
    else if(kind==='enable'||kind==='disable'||kind==='open'){setDemo(false);setResult(null);sampleAt.current=null;setExpired(false)}
    try{const next=await window.idleproject.companionCommand(kind==='interval'?{kind,accountId,interval:interval??5000}:{kind,accountId});if(active.current&&revision.current===ticket){sampleAt.current=next.hud?performance.now():null;if(!next.authorized||next.hud?.hunt.status==='stale')setCaptured(null);setExpired(false);setResult(next)}}
    catch{if(active.current&&revision.current===ticket){setCaptured(null);setResult({status:'unavailable',authorized:false,hud:null})}}
    finally{pending.current=false;if(active.current){setBusy(false);if(dirty.current){const next=dirty.current;dirty.current=null;void run(next)}}}
  }
  useEffect(()=>{
    active.current=true
    void run('open')
    closeRef.current?.focus()
    const off=window.idleproject.onExtensionChanged(()=>{
      revision.current++;setCaptured(null);setResult(null);sampleAt.current=null;setExpired(false);setDemo(false)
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
  const auto=!!result?.live&&result.authorized&&!paused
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
  return <aside data-testid="companion-panel" data-account={accountId} aria-label={t('title')} aria-busy={busy} className="flex h-full w-full flex-col gap-4 overflow-y-auto rounded-lg border border-default-200 bg-canvas p-4 text-foreground shadow-lg">
    <div className="flex items-center gap-2">
      <h2 className="min-w-0 flex-1 text-base font-semibold">{extension.manifest.name[locale]??extension.manifest.name.en} <span className="text-xs text-muted">v{extension.manifest.version}</span></h2>
      <button ref={closeRef} type="button" data-companion-action="return" className="flex shrink-0 items-center gap-2 rounded-md border border-default-200 px-3 py-2 text-sm hover:bg-default-100 focus-visible:outline focus-visible:outline-2" onClick={onClose}><Gamepad2 className="size-4"/>{t('returnToGame')}</button>
    </div>
    <div className="rounded-md border border-default-200 p-3">
      <p className="text-xs text-muted">{t('account')}</p>
      <p className="break-words font-semibold">{snapshot.accounts[accountId]?.name}</p>
      <p className="mt-1 text-xs text-muted">{t('scope')}</p>
    </div>
    <p role="status" className="text-sm text-muted">{busy?t('loading'):showingDemo?huntText(locale,'demoNotice'):expired?huntText(locale,'expired'):!result?t('unavailable'):result.status==='ready'&&!hud?t('waiting'):t(result.status)}</p>
    <div className="grid grid-cols-2 gap-2">
      <div className="rounded-md border border-default-200 p-3"><p className="text-xs text-muted">{t('level')}</p><p className="text-xl font-semibold tabular-nums" data-companion-value="level">{fmt(hud?.level)}</p></div>
      <div className="rounded-md border border-default-200 p-3"><p className="text-xs text-muted">{t('gold')}</p><p className="text-xl font-semibold tabular-nums" data-companion-value="gold">{fmt(hud?.gold)}</p></div>
    </div>
    <div className="rounded-md border border-default-200 p-3">
      <p className="text-xs text-muted">{t('xp')}</p>
      <p className="mt-1 text-sm font-semibold tabular-nums" data-companion-value="xp">{hud?.xp?fmt(hud.xp.current)+' / '+fmt(hud.xp.required):'—'}</p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-default-200" role={hud?.xp?'progressbar':undefined} aria-label={hud?.xp?t('xp'):undefined} aria-valuenow={hud?.xp?Math.round(pct):undefined}><div className="h-full bg-blue-500" style={{width:pct+'%'}}/></div>
    </div>
    {canDemo?<Button data-companion-action="demo" variant="secondary" onPress={()=>setDemo(value=>!value)}>{huntText(locale,showingDemo?'hideDemo':'demo')}</Button>:null}
    <HuntDashboard hunt={hud?.hunt??null} locale={locale} metrics={extension.dashboard?.metrics??[]} demo={showingDemo} expired={expired}/>
    {extension.dashboard&&extension.dashboard.version>=2?<InventoryMarket automatic={extension.dashboard.version===4} hud={hud} capture={result?.authorized&&captured&&huntSampleFresh(captured.at,performance.now())?captured.hud:null} locale={locale} demo={showingDemo}/>:null}
    {result?.live&&result.authorized?<div className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted">{!paused?liveText(locale,'auto')+' · '+interval/1000+'s':liveText(locale,'resume')}</span><select aria-label={liveText(locale,'frequency')} data-companion-action="interval" value={interval} disabled={busy} className="rounded border border-default-200 bg-canvas px-2 py-1 text-sm" onChange={e=>void run('interval',Number(e.target.value)===1000?1000:5000)}>{(extension.dashboard?.intervals??[1000,5000]).map(ms=><option key={ms} value={ms}>{ms===1000?liveText(locale,'fast'):liveText(locale,'economy')}</option>)}</select><Button size="sm" variant="secondary" data-companion-action="pause" onPress={()=>setPaused(value=>!value)}>{liveText(locale,paused?'resume':'pause')}</Button></div>:null}
    {result?.live&&!result.authorized&&result.status==='unavailable'?<Button variant="secondary" data-companion-action="retry" isDisabled={busy} onPress={()=>void run('open')}>{liveText(locale,'retry')}</Button>:null}
    {result?.status!=='preview'&&result?.authorized?<><Button data-companion-action="read" isDisabled={busy} onPress={()=>void run('read')}><RefreshCw className="size-4"/>{t('refresh')}</Button><Button variant="secondary" data-companion-action="disable" isDisabled={busy} onPress={()=>void run('disable')}>{t('disable')}</Button></>:result?.status==='locked'?<Button data-companion-action="enable" isDisabled={busy} onPress={()=>void run('enable')}>{t('enable')}</Button>:null}
  </aside>
}
