import {useMemo,useState} from 'react'
import {Search,Package,LayoutGrid,List} from 'lucide-react'
import type {Locale} from '@shared/types'
import type {CatalogSnapshot,CatalogRow} from '@shared/extensions/inventoryMarket'
import {catalogCategories,filterCatalog,type CatalogFilters} from '@shared/extensions/catalogBrowse'
import {catalogText} from '@shared/extensions/catalogText'
import {inventoryText} from '@shared/extensions/inventoryText'
import {chromeAriaLocale} from '@shared/i18n'

const defaults:CatalogFilters={query:'',kind:'all',category:'all',sort:'name'}
const EMPTY:readonly CatalogRow[]=[]
export function MarketCatalog({catalog,age,locale}:{catalog?:CatalogSnapshot;age?:number;locale:Locale}){
 const [filters,setFilters]=useState<CatalogFilters>(defaults)
 const [view,setView]=useState<'list'|'grid'>('list')
 const t=(key:Parameters<typeof catalogText>[1])=>catalogText(locale,key)
 const i=(key:Parameters<typeof inventoryText>[1])=>inventoryText(locale,key)
 const rows=catalog?.rows??EMPTY
 const categories=useMemo(()=>catalogCategories(rows),[rows])
 const effective={...filters,category:filters.category==='all'||categories.includes(filters.category)?filters.category:'all'} as CatalogFilters
 const filtered=filterCatalog(rows,effective,chromeAriaLocale(locale))
 const fmt=(n:number)=>new Intl.NumberFormat(chromeAriaLocale(locale)).format(n)
 const field='min-w-0 rounded-md border border-default-200 bg-canvas px-2 py-1.5 text-xs focus-visible:outline focus-visible:outline-2'
 const image=(r:CatalogRow)=><span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-default-100">{r.sprite?<img data-testid="market-sprite" className="size-8 object-contain [image-rendering:pixelated]" src={r.sprite} alt=""/>:<Package className="size-5 text-muted" aria-label={t('spriteMissing')}/>}</span>
 const label=(r:CatalogRow)=>r.kind==='species'?t('species'):t(r.category??'unknown')
 return <div data-testid="catalog-slice" data-status={catalog?.status??'unavailable'} className="flex min-h-0 flex-1 flex-col">
   <p className="mt-2 text-xs text-muted">{i('catalogHelp')}{age!==undefined?' · '+i('sampleAge')+': '+age+'s':''}</p>
   <div className="mt-3 flex flex-wrap items-center gap-2">
     <label className="relative min-w-32 flex-1"><Search className="pointer-events-none absolute left-2 top-2 size-4 text-muted"/><input data-market-search aria-label={t('search')} placeholder={t('search')} maxLength={120} className={field+' w-full pl-8'} value={filters.query} onChange={e=>setFilters(f=>({...f,query:e.target.value}))}/></label>
     <select data-market-kind aria-label={t('category')} className={field} value={filters.kind} onChange={e=>setFilters(f=>({...f,kind:e.target.value as CatalogFilters['kind'],category:'all'}))}><option value="all">{t('all')}</option><option value="item">{t('items')}</option><option value="species">{t('species')}</option></select>
     {filters.kind!=='species'&&categories.length?<select data-market-category aria-label={t('category')} className={field} value={effective.category} onChange={e=>setFilters(f=>({...f,category:e.target.value as CatalogFilters['category']}))}><option value="all">{t('category')}: {t('all')}</option>{categories.map(c=><option key={c} value={c}>{t(c)}</option>)}</select>:null}
     <select data-market-sort aria-label={t('sort')} className={field} value={filters.sort} onChange={e=>setFilters(f=>({...f,sort:e.target.value as CatalogFilters['sort']}))}><option value="name">{t('name')}</option><option value="price-asc">{t('low')}</option><option value="price-desc">{t('high')}</option></select>
     <div className="flex rounded-md border border-default-200 p-0.5">{(['list','grid'] as const).map(v=>{const Icon=v==='list'?List:LayoutGrid;return <button type="button" key={v} data-market-view={v} aria-label={t(v)} aria-pressed={view===v} title={t(v)} className={'rounded p-1.5 '+(view===v?'bg-default-200':'text-muted hover:bg-default-100')} onClick={()=>setView(v)}><Icon className="size-4"/></button>})}</div>
   </div>
   <div className="my-2 flex items-center justify-between gap-2 text-xs text-muted"><span data-testid="market-result-count">{t('results')}: {filtered.length}/{rows.length}</span><button type="button" className="underline-offset-2 hover:underline" onClick={()=>setFilters(defaults)}>{t('clear')}</button></div>
   {!filtered.length?<p className="mt-2 text-xs text-muted">{rows.length?t('noMatch'):i('unavailable')}</p>:<div className="min-h-0 flex-1 overflow-auto">
   {view==='list'?<table className="w-full text-sm"><thead className="sticky top-0 z-10 bg-canvas"><tr className="text-left text-xs text-muted"><th className="p-2">{i('item')}</th><th className="p-2 text-right">{i('catalogPrice')}</th></tr></thead><tbody>{filtered.map((r,n)=><tr key={r.kind+':'+r.name+':'+n} className="border-t border-default-200 hover:bg-default-100/40"><td className="p-2"><div className="flex items-center gap-3">{image(r)}<div className="min-w-0"><p className="break-words font-medium">{r.name}</p><small className="text-muted">{label(r)}</small></div></div></td><td className="p-2 text-right font-semibold tabular-nums">{fmt(r.gold)}</td></tr>)}</tbody></table>:<div data-testid="market-card-grid" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,150px),1fr))] gap-2">{filtered.map((r,n)=><article key={r.kind+':'+r.name+':'+n} className="flex min-w-0 flex-col gap-2 rounded-lg border border-default-200 bg-canvas-soft p-3"><div className="flex items-center gap-2">{image(r)}<span className="text-xs text-muted">{label(r)}</span></div><p className="break-words text-sm font-medium">{r.name}</p><div className="mt-auto"><p className="text-xs text-muted">{i('catalogPrice')}</p><p className="font-semibold tabular-nums">{fmt(r.gold)}</p></div></article>)}</div>}
   </div>}
 </div>
}
