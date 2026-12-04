import { useEffect,useRef,useState } from 'react'
import { Button } from '@heroui/react'
import { Maximize2,Gamepad2,RefreshCw,X } from 'lucide-react'
import { companionText,type CompanionCommand,type CompanionResult } from '@shared/extensions/companion'
import { chromeAriaLocale } from '@shared/i18n'
import { useAppStore } from '../store'

export function CompanionPanel({accountId,pinned,onPin,onClose}:{accountId:string;pinned:boolean;onPin:()=>void;onClose:()=>void}){
  const snapshot=useAppStore(s=>s.snapshot),locale=snapshot.locale
  const t=(key:Parameters<typeof companionText>[1])=>companionText(locale,key)
  const [result,setResult]=useState<CompanionResult|null>(null)
  const [busy,setBusy]=useState(false)
  const active=useRef(false),pending=useRef(false),revision=useRef(0),dirty=useRef(false)
  const closeRef=useRef<HTMLButtonElement>(null)
  async function run(kind:CompanionCommand['kind']){
    if(pending.current)return
    pending.current=true;setBusy(true)
    const ticket=revision.current
    if(kind!=='status')setResult(null)
    try{const next=await window.idleproject.companionCommand({kind,accountId});if(active.current&&revision.current===ticket)setResult(next)}
    catch{if(active.current&&revision.current===ticket)setResult({status:'unavailable',authorized:false,hud:null})}
    finally{pending.current=false;if(active.current){setBusy(false);if(dirty.current){dirty.current=false;void run('status')}}}
  }
  useEffect(()=>{
    active.current=true
    void run('status')
    closeRef.current?.focus()
    const off=window.idleproject.onExtensionChanged(()=>{
      revision.current++;setResult(null)
      if(pending.current)dirty.current=true;else void run('status')
    })
    return()=>{active.current=false;revision.current++;off()}
  },[])
  const hud=result?.hud
  const fmt=(value:number|null|undefined)=>value==null?'—':new Intl.NumberFormat(chromeAriaLocale(locale)).format(value)
  const pct=hud?.xp?Math.min(100,hud.xp.current/hud.xp.required*100):0
  return <aside data-testid="companion-panel" data-pinned={pinned} data-account={accountId} aria-label={t('title')} aria-busy={busy} className="flex h-full w-full flex-col gap-4 overflow-y-auto rounded-lg border border-default-200 bg-canvas p-4 text-foreground shadow-lg">
    <div className="flex items-center gap-2">
      <h2 className="min-w-0 flex-1 text-base font-semibold">{t('title')}</h2>
      {pinned?<Button size="sm" variant="secondary" data-companion-action="return" onPress={onClose}><Gamepad2 className="size-4"/>{t('unpin')}</Button>:<Button isIconOnly size="sm" variant="ghost" aria-label={t('pin')} data-companion-action="pin" onPress={onPin}><Maximize2 className="size-4"/></Button>}
      <button ref={closeRef} type="button" data-companion-action="close" aria-label={t('close')} className="rounded p-1.5 hover:bg-default-100 focus-visible:outline focus-visible:outline-2" onClick={onClose}><X className="size-4"/></button>
    </div>
    <div className="rounded-md border border-default-200 p-3">
      <p className="text-xs text-muted">{t('account')}</p>
      <p className="break-words font-semibold">{snapshot.accounts[accountId]?.name}</p>
      <p className="mt-1 text-xs text-muted">{t('scope')}</p>
    </div>
    <p role="status" className="text-sm text-muted">{busy?t('loading'):!result?t('unavailable'):result.status==='ready'&&!hud?t('waiting'):t(result.status)}</p>
    <div className="grid grid-cols-2 gap-2">
      <div className="rounded-md border border-default-200 p-3"><p className="text-xs text-muted">{t('level')}</p><p className="text-xl font-semibold tabular-nums" data-companion-value="level">{fmt(hud?.level)}</p></div>
      <div className="rounded-md border border-default-200 p-3"><p className="text-xs text-muted">{t('gold')}</p><p className="text-xl font-semibold tabular-nums" data-companion-value="gold">{fmt(hud?.gold)}</p></div>
    </div>
    <div className="rounded-md border border-default-200 p-3">
      <p className="text-xs text-muted">{t('xp')}</p>
      <p className="mt-1 text-sm font-semibold tabular-nums" data-companion-value="xp">{hud?.xp?fmt(hud.xp.current)+' / '+fmt(hud.xp.required):'—'}</p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-default-200" role={hud?.xp?'progressbar':undefined} aria-label={hud?.xp?t('xp'):undefined} aria-valuenow={hud?.xp?Math.round(pct):undefined}><div className="h-full bg-blue-500" style={{width:pct+'%'}}/></div>
    </div>
    {result?.status!=='preview'&&result?.authorized?<><Button data-companion-action="read" isDisabled={busy} onPress={()=>void run('read')}><RefreshCw className="size-4"/>{t('refresh')}</Button><Button variant="secondary" data-companion-action="disable" isDisabled={busy} onPress={()=>void run('disable')}>{t('disable')}</Button></>:result?.status==='locked'?<Button data-companion-action="enable" isDisabled={busy} onPress={()=>void run('enable')}>{t('enable')}</Button>:null}
  </aside>
}
