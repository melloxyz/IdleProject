import { diagnosticDefinition, extensionDiagnostic } from '@shared/diagnosticCodes'
import { createSupportContext } from '@shared/support'
import { t as chromeText } from '@shared/i18n'
import { useEffect, useState, useRef } from 'react'
import { Button } from '@heroui/react'
import { Marketplace, type MarketplaceSection } from './Marketplace'
import { marketplaceText } from '@shared/marketplace/text'
import { extensionText } from '@shared/extensions/centerText'
import type { CenterResult, ExtensionCommand } from '@shared/extensions/center'
import { useAppStore } from '../store'

export function ExtensionSettings({initialSection='installed'}:{initialSection?:MarketplaceSection}){
  const [section,setSection]=useState<MarketplaceSection>(initialSection)
  const snapshot=useAppStore(s=>s.snapshot)
  const locale=snapshot.locale
  const t=(key:Parameters<typeof extensionText>[1])=>extensionText(locale,key)
  const [result,setResult]=useState<CenterResult|null>(null)
  const [busy,setBusy]=useState(false)
  const [failed,setFailed]=useState(false)
  const [selected,setSelected]=useState<Record<string,string>>({})
  const active=useRef(true)
  const pending=useRef(false)
  const dirty=useRef(false)
  async function run(command:ExtensionCommand){
    if(pending.current)return
    pending.current=true;setBusy(true);setFailed(false)
    try{const next=await window.idleproject.extensionCommand(command);if(active.current&&!dirty.current)setResult(next)}
    catch{if(active.current)setFailed(true)}
    finally{
      pending.current=false
      if(active.current){
        setBusy(false)
        if(dirty.current){dirty.current=false;void run({kind:'list'})}
      }
    }
  }
  useEffect(()=>{
    active.current=true
    void run({kind:'list'})
    const off=window.idleproject.onExtensionChanged(()=>{
      if(active.current){setResult(null);if(pending.current)dirty.current=true;else void run({kind:'list'})}
    })
    return()=>{active.current=false;off()}
  },[])
  return <div className="flex flex-col gap-3" data-testid="extension-center" aria-busy={busy}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{t('title')}</h3>
      {section==='installed'?<div className="flex gap-2">
        <Button size="sm" variant="secondary" isDisabled={busy} onPress={()=>void run({kind:'list'})}>{t('refresh')}</Button>
        <Button size="sm" isDisabled={busy||result?.status==='unavailable'} onPress={()=>void run({kind:'pick'})}>{t('install')}</Button>
      </div>:null}
    </div>
    <nav aria-label={t('title')} className="flex flex-wrap gap-1 rounded-lg border border-hairline p-1">
      {(['marketplace','installed','updates','developer'] as const).map(key=><button type="button" key={key} data-marketplace-section={key} aria-pressed={section===key} onClick={()=>setSection(key)} className={'rounded-md px-2.5 py-2 text-xs font-medium focus-visible:outline focus-visible:outline-2 '+(section===key?'bg-default-200 text-foreground':'text-muted hover:bg-canvas-soft')}>{marketplaceText(locale,key)}</button>)}
    </nav>
    {section!=='installed'?<Marketplace section={section} installed={result}/>:<>
    <p className="text-xs text-muted">{t('restricted')}</p>
    <div role="status" aria-live="polite" className="text-sm">
      {failed||result?.status==='failed'?t('failed'):result?.status==='unavailable'?t('unavailable'):result&&result.entries.length===0?t('empty'):null}
      {failed||result?.status==='failed'||result?.status==='unavailable'?<span className="ml-2 font-mono text-xs text-muted">{diagnosticDefinition(extensionDiagnostic(failed?'failed':result?.status??'failed'))?.id} <button type="button" className="font-sans text-signal" onClick={()=>{const context=createSupportContext(extensionDiagnostic(failed?'failed':result?.status??'failed'));if(context)useAppStore.getState().setDialog({id:'support',context})}}>{chromeText(locale,'supportBug')}</button></span>:null}
    </div>
    <div className="flex max-h-[48vh] flex-col gap-3 overflow-y-auto">
      {result?.entries.map(e=>{
        const m=e.manifest
        const accounts=e.accounts.filter(a=>Object.hasOwn(snapshot.accounts,a.id))
        const a=accounts.find(a=>a.id===selected[m.id])??accounts[0]
        return <section key={m.id} className="flex flex-col gap-2 rounded-lg border border-default-200 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 break-words"><h4 className="font-semibold">{m.name[locale]??m.name.en}</h4><p className="text-xs text-muted">{m.id} · {m.version}</p></div>
            <Button size="sm" variant="secondary" isDisabled={busy} onPress={()=>void run({kind:'remove',id:m.id,digest:e.digest})}>{t('remove')}</Button>
          </div>
          <p className="text-xs text-muted">{e.provenance==='marketplace-official'?marketplaceText(locale,'official'):e.provenance==='marketplace-community'?marketplaceText(locale,'community'):t('unverified')}{e.blocked?' · '+marketplaceText(locale,'blocked'):''}{!e.compatible?' · '+t('incompatible'):''}</p>
          <p className="break-words text-sm">{m.description[locale]??m.description.en}</p>
          <p className="break-words text-xs">{t('requested')}: {m.permissions.join(', ')||t('none')}</p>
          {a?<><label className="text-xs text-muted">{t('scope')}
            <select className="mt-1 w-full rounded border border-default-200 bg-canvas p-2 text-sm text-foreground" value={a.id} onChange={event=>setSelected(prev=>({...prev,[m.id]:event.target.value}))}>
              {accounts.map(item=><option key={item.id} value={item.id}>{snapshot.accounts[item.id].name} · {item.enabled?t('enabled'):t('disabled')}</option>)}
            </select></label>
            <Button size="sm" variant="secondary" isDisabled={busy||(!a.enabled&&(!e.compatible||!e.hasPanel))} onPress={()=>void run({kind:a.enabled?'disable':'enable',id:m.id,digest:e.digest,accountId:a.id})}>{a.enabled?t('disable'):t('enable')}</Button>
            {e.dashboard?<p className="text-xs text-muted">{m.name[locale]??m.name.en} · {e.dashboard.intervals.map(ms=>ms/1000+'s').join(' / ')}</p>:a.enabled&&a.live&&e.panel?<div className="rounded-lg border border-default-200 p-3"><p className="text-xs text-muted">{t('panel')}</p><h5 className="break-words font-semibold">{e.panel.title}</h5><p className="break-words text-sm">{e.panel.text}</p></div>:<p className="text-xs text-muted">{t('noPanel')}</p>}
          </>:<p className="text-sm text-muted">{t('noAccount')}</p>}
        </section>
      })}
    </div>
    </>}
  </div>
}
