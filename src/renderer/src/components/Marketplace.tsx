import {diagnosticDefinition,marketplaceDiagnostic} from '@shared/diagnosticCodes'
import {createSupportContext} from '@shared/support'
import {t as chromeText} from '@shared/i18n'
import {useEffect,useMemo,useRef,useState} from 'react'
import {Button} from '@heroui/react'
import {ArrowLeft,BookOpen,Package,RefreshCw,Search,ShieldCheck,Store} from 'lucide-react'
import {marketplaceRows,type MarketplaceRow,type MarketplaceView,type MarketplaceCommand} from '@shared/marketplace/view'
import {marketplaceText} from '@shared/marketplace/text'
import {MARKETPLACE_REPOSITORY,marketplaceCategories} from '@shared/marketplace/catalog'
import type {CenterResult} from '@shared/extensions/center'
import {useAppStore} from '../store'

export type MarketplaceSection='marketplace'|'installed'|'updates'|'developer'
export function Marketplace({section,installed}:{section:'marketplace'|'updates'|'developer';installed:CenterResult|null}){
  const locale=useAppStore(s=>s.snapshot.locale),tabs=useAppStore(s=>s.snapshot.tabs),host=useAppStore(s=>s.version)
  const t=(key:Parameters<typeof marketplaceText>[1])=>marketplaceText(locale,key)
  const [view,setView]=useState<MarketplaceView|null>(null),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false)
  const [query,setQuery]=useState(''),[category,setCategory]=useState(''),[gameOrigin,setGameOrigin]=useState(''),[selected,setSelected]=useState<string|null>(null)
  const [feedback,setFeedback]=useState<'installOk'|'installCancelled'|'installFailed'|null>(null)
  const generation=useRef(0),pending=useRef(false),detailRef=useRef<HTMLHeadingElement>(null),lastEntry=useRef<string|null>(null),panelRef=useRef<HTMLDivElement>(null)
  async function refresh(kind:MarketplaceCommand['kind']){
    if(pending.current)return
    const token=generation.current;pending.current=true;setBusy(true);setFailed(false)
    try{const next=await window.idleproject.marketplaceCommand({kind});if(generation.current===token)setView(next)}
    catch{if(generation.current===token){setFailed(true);setView(null)}}
    finally{if(generation.current===token){pending.current=false;setBusy(false)}}
  }
  useEffect(()=>{
    generation.current++;pending.current=false
    void refresh('stale')
    const timer=setInterval(()=>void refresh('stale'),6*3600*1000)
    const inspect=setInterval(()=>void refresh('inspect'),60*1000)
    return()=>{generation.current++;pending.current=false;clearInterval(timer);clearInterval(inspect)}
  },[])
  const games=useMemo(()=>{
    const map=new Map<string,string>()
    for(const tab of tabs){try{const origin=new URL(tab.baseUrl).origin;if(origin.startsWith('https://')||origin.startsWith('http://'))map.set(origin,tab.name)}catch{/* invalid tab ignored */}}
    return [...map].sort((a,b)=>a[1].localeCompare(b[1],locale))
  },[tabs,locale])
  const rows=useMemo(()=>view?.catalog&&host?marketplaceRows(view.catalog,{locale,host,query:section==='updates'?'':query,category:section==='updates'?'':category,gameOrigin:section==='updates'?'':gameOrigin,revokedDigests:view.revokedDigests,installed:installed?.entries.map(e=>({id:e.manifest.id,version:e.manifest.version,digest:e.digest,provenance:e.provenance}))??[],fresh:view.fresh}):[],[view,host,locale,query,category,gameOrigin,installed,section])
  async function install(row:MarketplaceRow){
    if(pending.current||!view?.fresh||!view.catalogDigest||!installed||installed.status!=='ok')return
    const target=row.installed?row.update:row.release
    if(!target||row.revoked||!row.compatible)return
    const token=generation.current;pending.current=true;setBusy(true);setFeedback(null)
    try{
      const result=await window.idleproject.marketplaceInstall({kind:'install',id:target.manifest.id,sha256:target.sha256,catalogDigest:view.catalogDigest,previousDigest:row.installed?.digest??null})
      if(generation.current===token)setFeedback(result.status==='ok'?'installOk':result.status==='cancelled'?'installCancelled':'installFailed')
    }catch{if(generation.current===token)setFeedback('installFailed')}
    finally{if(generation.current===token){pending.current=false;setBusy(false);void refresh('inspect')}}
  }
  const visible=section==='updates'?rows.filter(r=>r.update):rows
  const detail=visible.find(r=>r.release.manifest.id===selected)
  useEffect(()=>{setSelected(null)},[section])
  useEffect(()=>{if(detail)detailRef.current?.focus()},[detail?.release.manifest.id])
  const close=()=>{setSelected(null);requestAnimationFrame(()=>{const button=Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>("[data-marketplace-entry]")??[]).find(b=>b.dataset.marketplaceEntry===lastEntry.current);(button??panelRef.current?.querySelector<HTMLInputElement>("input"))?.focus()})}
  const label=(row:MarketplaceRow)=>row.official?t('official'):t('community')
  const state=failed?'unavailable':view?.status??'unavailable'
  const diagnostic=failed||view?diagnosticDefinition(marketplaceDiagnostic(state)):null
  const date=(value:number)=>new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(value*1000)
  return <div ref={panelRef} className="flex flex-col gap-3" data-testid="marketplace-panel" aria-busy={busy} onKeyDown={e=>{if(e.key==='Escape'&&detail){e.stopPropagation();e.preventDefault();close()}}}>
    {section==='developer'?<section className="rounded-xl border border-hairline bg-canvas-soft p-4 space-y-3"><BookOpen className="size-5 text-muted" aria-hidden="true"/><h4 className="font-semibold">{t('developer')}</h4><p className="text-sm text-muted">{t('resources')}</p><div className="space-y-1 text-xs break-all"><p>{t('sdk')}: <code>docs/extensions/SDK.md</code></p><p>{t('repo')}: <code>{MARKETPLACE_REPOSITORY}</code></p></div></section>:<>
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="font-semibold">{t(section)}</h4><p className="mt-1 text-xs text-muted">{t('intro')}</p></div><Button size="sm" variant="secondary" isDisabled={busy} onPress={()=>void refresh('refresh')}><RefreshCw className="size-4"/>{t('refresh')}</Button></div>
      <div className="rounded-lg border border-hairline bg-canvas-soft p-3 text-xs" data-marketplace-status={state} role="status" aria-live="polite"><div className="flex items-center gap-2"><ShieldCheck className="size-4 shrink-0" aria-hidden="true"/>{busy?t('loading'):t(state)}{!busy&&diagnostic?<span className="font-mono text-muted">{diagnostic.id} <button type="button" className="font-sans text-signal" onClick={()=>{const context=createSupportContext(marketplaceDiagnostic(state));if(context)useAppStore.getState().setDialog({id:'support',context})}}>{chromeText(locale,'supportBug')}</button></span>:null}</div>{view?.catalog?<p className="mt-1 text-muted">{t('revision')} {view.catalog.revision} · {t('expires')}: {date(view.catalog.expiresAt)}</p>:null}</div>
      {feedback?<p role="status" className="text-sm">{t(feedback)}{feedback==='installFailed'? <span className="ml-2 font-mono text-xs text-muted">{diagnosticDefinition('marketplace-install-failed')?.id} <button type="button" className="font-sans text-signal" onClick={()=>{const context=createSupportContext('marketplace-install-failed');if(context)useAppStore.getState().setDialog({id:'support',context})}}>{chromeText(locale,'supportBug')}</button></span>:null}</p>:null}
      {detail?<section className="rounded-xl border border-hairline p-4 space-y-3" data-testid="marketplace-detail">
        <Button size="sm" variant="secondary" onPress={close}><ArrowLeft className="size-4"/>{t('back')}</Button>
        <h4 ref={detailRef} tabIndex={-1} className="font-semibold break-words">{detail.release.manifest.name[locale]??detail.release.manifest.name.en}</h4>
        <p className="text-xs text-muted">{label(detail)} · {detail.publisher.githubLogin}</p>
        <p className="text-sm break-words">{detail.release.manifest.description[locale]??detail.release.manifest.description.en}</p>
        <dl className="grid gap-2 text-xs"><div><dt className="text-muted">{t('version')}</dt><dd>{detail.release.manifest.version}</dd></div><div><dt className="text-muted">{t('engine')}</dt><dd>{detail.release.manifest.engine}</dd></div><div><dt className="text-muted">{t('scope')}</dt><dd className="break-all">{detail.release.manifest.scope.kind==='universal'?t('universal'):detail.release.manifest.scope.origins.join(', ')}</dd></div><div><dt className="text-muted">{t('permissions')}</dt><dd>{detail.release.manifest.permissions.join(', ')||'—'}</dd></div><div><dt className="text-muted">{t('source')}</dt><dd className="break-all">{detail.release.sourceCommit}</dd></div><div><dt className="text-muted">{t('digest')}</dt><dd className="break-all">{detail.release.sha256}</dd></div><div><dt className="text-muted">{t('size')}</dt><dd>{new Intl.NumberFormat(locale).format(detail.release.size)}</dd></div></dl>
        {view?.fresh&&installed?.status==='ok'&&detail.compatible&&!detail.revoked&&(!detail.installed||detail.update)?<Button size="sm" isDisabled={busy} onPress={()=>void install(detail)}>{t(detail.legacyMigration?'migrationAction':detail.installed?'updateAction':'installAction')}</Button>:null}
        {detail.revoked?<p className="text-xs font-semibold">{t('revoked')}</p>:!detail.compatible?<p className="text-xs font-semibold">{t('incompatible')}</p>:null}
      </section>:<>
        {section==='marketplace'?<div className="grid grid-cols-2 gap-2"><label className="col-span-2 flex items-center gap-2 rounded-lg bg-field px-3"><Search className="size-4 text-muted" aria-hidden="true"/><input aria-label={t('search')} placeholder={t('search')} maxLength={256} value={query} onChange={e=>setQuery(e.target.value)} className="h-9 min-w-0 flex-1 bg-transparent text-sm"/></label><select aria-label={t('all')} className="min-w-0 rounded-lg bg-field p-2 text-sm" value={category} onChange={e=>setCategory(e.target.value)}><option value="">{t('all')}</option>{marketplaceCategories.map(c=><option key={c} value={c}>{t(c)}</option>)}</select><select aria-label={t('allGames')} className="min-w-0 rounded-lg bg-field p-2 text-sm" value={gameOrigin} onChange={e=>setGameOrigin(e.target.value)}><option value="">{t('allGames')}</option>{games.map(([origin,name])=><option key={origin} value={origin}>{name}</option>)}</select></div>:null}
        <div className="flex max-h-[34vh] flex-col gap-2 overflow-y-auto">{visible.map(row=><button type="button" key={row.release.manifest.id} data-marketplace-entry={row.release.manifest.id} onClick={()=>{lastEntry.current=row.release.manifest.id;setSelected(row.release.manifest.id)}} className="flex items-start gap-3 rounded-xl border border-hairline p-3 text-left hover:bg-canvas-soft focus-visible:outline focus-visible:outline-2"><Package className="mt-1 size-5 shrink-0 text-muted" aria-hidden="true"/><span className="min-w-0 flex-1"><span className="block font-semibold break-words">{row.release.manifest.name[locale]??row.release.manifest.name.en}</span><span className="block text-xs text-muted">{label(row)} · {row.publisher.githubLogin} · {t(row.category)}</span><span className="mt-1 block text-sm break-words">{row.release.manifest.description[locale]??row.release.manifest.description.en}</span><span className="mt-1 block text-xs">{row.revoked?t('revoked'):!row.compatible?t('incompatible'):row.installed?t('installedPackage'):row.release.manifest.version}{row.update?' · '+t(row.legacyMigration?'migrationAction':'updateTo')+' '+row.update.manifest.version:''}</span></span></button>)}
        {!visible.length?<div className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-hairline p-4 text-center text-sm text-muted"><Store className="size-6" aria-hidden="true"/>{busy?t('loading'):!view?.catalog?t(state):section==='updates'?t('noUpdates'):t('empty')}</div>:null}</div>
      </>}
      <p className="rounded-lg border border-hairline bg-canvas-soft p-3 text-xs text-muted">{t('installWarning')}</p>
    </>}
  </div>
}
