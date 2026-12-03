import { useEffect, useMemo, useState, useRef } from 'react'
import { Button } from '@heroui/react'
import { Gamepad2, Search, Plus, RefreshCw, ArrowLeft, X, Globe, Star, Library, Handshake } from 'lucide-react'
import { ArtworkQueue } from '@shared/catalog/artworkQueue'
import { catalogSections, hubCategoryKeys, hubText, primaryCatalogUrl, categoryLabel } from '@shared/catalog/hubView'
import { localizedText } from '@shared/catalog/search'
import { matchCatalogTabs } from '@shared/catalog/matching'
import type { CatalogEntry } from '@shared/catalog/types'
import type { CatalogSnapshot, CatalogRefreshMode } from '@shared/catalog/status'
import type { Locale } from '@shared/types'
import { useAppStore } from '../store'

const artworkQueue = new ArtworkQueue()

function Artwork({ entry }: { entry: CatalogEntry }) {
  const [src, setSrc] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const digest = entry.image?.kind === 'asset' ? entry.image.sha256 : null
  useEffect(() => {
    if (!digest || !ref.current) return
    let cancelled = false
    let release: (() => void) | undefined
    const observer = new IntersectionObserver(items => {
      if (!items.some(item => item.isIntersecting)) return
      observer.disconnect()
      const task = artworkQueue.acquire(entry.id + ':' + digest, () => window.idleproject.getCatalogImage(entry.id))
      release = task.release
      void task.result.then(value => {
        if (!cancelled && value && /^data:image\/(png|jpeg|webp);base64,/.test(value)) setSrc(value)
      }).catch(() => undefined)
    }, { rootMargin: '160px' })
    observer.observe(ref.current)
    return () => { cancelled = true; release?.(); observer.disconnect() }
  }, [entry.id, digest])
  return <div ref={ref} className="relative flex aspect-[16/9] items-center justify-center overflow-hidden rounded-lg bg-field text-muted">
    {src ? <img src={src} alt="" className="size-full object-cover" onError={() => setSrc(null)} /> : <Gamepad2 className="size-9 opacity-50" aria-hidden="true" />}
  </div>
}

export function GamesHub() {
  const snapshot = useAppStore(state => state.snapshot)
  const locale = snapshot.locale
  const h = (key: Parameters<typeof hubText>[1]) => hubText(locale, key)
  const [data, setData] = useState<CatalogSnapshot | null>(null)
  const [busy, setBusy] = useState(true)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const generation = useRef(0)
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const token = ++generation.current
    void window.idleproject.getCatalogSnapshot().then(value => {
      if (generation.current === token) setData(value)
      return window.idleproject.refreshCatalog('stale')
    }).then(value => { if (generation.current === token) setData(value) })
      .catch(() => { if (generation.current === token) setFailed(true) })
      .finally(() => { if (generation.current === token) setBusy(false) })
    return () => { generation.current++ }
  }, [])
  const refresh = (mode: CatalogRefreshMode) => {
    if (busy) return
    const token = ++generation.current
    setBusy(true); setFailed(false)
    void window.idleproject.refreshCatalog(mode).then(value => { if (generation.current === token) setData(value) })
      .catch(() => { if (generation.current === token) setFailed(true) })
      .finally(() => { if (generation.current === token) setBusy(false) })
  }
  const catalog = data?.catalog
  const categories = useMemo(() => catalog ? hubCategoryKeys(catalog) : [], [catalog])
  const effectiveCategory = categories.includes(category) ? category : ''
  const sections = useMemo(() => catalog ? catalogSections(catalog, locale, query, effectiveCategory) : { all: [], partners: [], featured: [] }, [catalog, locale, query, effectiveCategory])
  const detail = catalog?.entries.find(entry => entry.id === selected && entry.enabled)
  const manual = () => useAppStore.getState().setDialog({ id: 'tab-create' })
  const openDetails = (entry: CatalogEntry) => setSelected(entry.id)
  const closeDetails = () => { setSelected(null); requestAnimationFrame(() => searchRef.current?.focus()) }
  const match = (entry: CatalogEntry) => matchCatalogTabs(entry, snapshot.tabs)
  const categoryName = (key: string) => categoryLabel(locale,key)
  return <div id="games-hub" className="h-full overflow-y-auto bg-canvas" aria-label={h('title')} onKeyDown={event => { if (detail && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeDetails() } }}>
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-7 md:px-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted"><Library className="size-4" /> IdleProject</div>
          <h1 className="font-display text-3xl">{h('title')}</h1>
          <p className="mt-1 text-sm text-muted">{h('subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" isDisabled={busy} onPress={() => refresh('manual')} aria-label={h('refresh')}><RefreshCw className="size-4" />{h('refresh')}</Button>
          <Button size="sm" onPress={manual}><Plus className="size-4" />{h('manual')}</Button>
        </div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas-soft px-4 py-3 text-xs text-muted">
        <span role="status" aria-live="polite">{busy ? h(data ? 'checking' : 'loading') : failed || data?.error ? h(data ? 'error' : 'catalogUnavailable') : h('ready')}{catalog ? ' · '+h('revision')+' '+catalog.revision : ''}</span>
        {Object.values(snapshot.accounts).some(account => account.status === 'running') ? <span>{h('background')}</span> : null}
      </div>
      {detail ? <section className="rounded-xl border border-hairline p-4" aria-label={h('details')}>
        <div className="mb-4 flex items-center justify-between gap-2">
          <Button size="sm" variant="ghost" onPress={closeDetails}><ArrowLeft className="size-4" />{h('back')}</Button>
          <Button isIconOnly size="sm" variant="ghost" aria-label={h('closeDetails')} onPress={closeDetails}><X className="size-4" /></Button>
        </div>
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <Artwork key={detail.id+JSON.stringify(detail.image)} entry={detail} />
          <div className="min-w-0 space-y-3">
            <h2 className="text-xl font-semibold break-words">{detail.name}</h2>
            <p className="text-sm text-muted break-words">{localizedText(detail.description,locale)}</p>
            <p className="text-xs text-muted">{detail.categories.map(categoryName).join(' · ')}</p>
            <p className="break-all text-xs select-text"><strong>{h('official')}: </strong>{detail.canonicalUrl}</p>
            <p className="text-xs text-muted">{h('reviewed')}: {detail.reviewedAt}</p>
            <div className="text-xs"><strong>{h('source')}</strong>{detail.sources.map(source => <p key={source} className="break-all select-text text-muted">{source}</p>)}</div>
            {detail.partner ? <div className="rounded-lg border border-hairline p-3 text-xs"><strong>{h(detail.partner.paid ? 'sponsored' : 'partner')}</strong><p className="mt-1 break-words text-muted">{localizedText(detail.partner.disclosure,locale)}</p></div> : null}
            {detail.referral ? <div className="rounded-lg bg-canvas-soft p-3 text-xs"><strong>{h('referralBadge')}</strong><p className="break-words">{localizedText(detail.referral.disclosure,locale)}</p><p className="break-all select-text text-muted">{detail.referral.url}</p></div> : null}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a href={primaryCatalogUrl(detail)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-foreground px-3 py-2 text-sm font-medium text-background focus-visible:outline-2 focus-visible:outline-ink"><Globe className="size-4" aria-hidden="true" />{h(detail.referral?'visitReferral':'visit')}</a>
              {detail.referral ? <a href={detail.canonicalUrl} target="_blank" rel="noopener noreferrer" className="rounded px-2 py-2 text-xs text-muted underline focus-visible:outline-2 focus-visible:outline-ink">{h('visitOfficial')}</a> : null}
            </div>
            <p className="text-xs text-muted">{h('later')}</p>
          </div>
        </div>
      </section> : <>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-48 flex-1 items-center gap-2 rounded-lg bg-field px-3"><Search className="size-4 text-muted" /><input ref={searchRef} aria-label={h('search')} placeholder={h('search')} value={query} maxLength={256} onChange={event=>setQuery(event.target.value)} className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none focus-visible:ring-1 focus-visible:ring-ink" /></div>
          <select aria-label={h('filter')} value={effectiveCategory} onChange={event=>setCategory(event.target.value)} className="h-9 max-w-56 rounded-lg bg-field px-3 text-sm text-foreground"><option value="">{h('categoryAll')}</option>{categories.map(key=><option key={key} value={key}>{categoryName(key)}</option>)}</select>
          {query || effectiveCategory ? <Button size="sm" variant="ghost" onPress={()=>{setQuery('');setCategory('')}}>{h('clear')}</Button> : null}
        </div>
        {sections.partners.length > 0 ? <section aria-label={h('partners')}><div className="mb-3"><h2 className="flex items-center gap-2 text-sm font-semibold"><Handshake className="size-4" />{h('partners')}</h2><p className="mt-1 text-xs text-muted">{h('partnerInfo')}</p></div><div className="hub-grid">{sections.partners.map(entry=><GameCard key={entry.id} entry={entry} locale={locale} match={match(entry)} onOpen={()=>openDetails(entry)} />)}</div></section> : null}
        {sections.featured.length > 0 ? <section><h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Star className="size-4" />{h('featured')}</h2><div className="hub-grid">{sections.featured.map(entry=><GameCard key={entry.id} entry={entry} locale={locale} match={match(entry)} onOpen={()=>openDetails(entry)} />)}</div></section> : null}
        <section aria-label={h('all')}>
          <h2 className="mb-3 text-sm font-semibold">{h('all')} <span className="ml-1 font-normal text-muted">{sections.all.length}</span></h2>
          {sections.all.length ? <div className="hub-grid">{sections.all.map(entry=><GameCard key={entry.id} entry={entry} locale={locale} match={match(entry)} onOpen={()=>openDetails(entry)} />)}</div> :
            <div className="flex min-h-52 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-hairline px-5 text-center">
              <Gamepad2 className="size-9 text-muted" /><p className="text-sm font-medium">{busy && !data ? h('loading') : !data ? h('catalogUnavailable') : query || effectiveCategory ? h('noResults') : h('empty')}</p>
              <p className="text-xs text-muted">{h('manualHint')}</p><Button size="sm" variant="secondary" onPress={manual}><Plus className="size-4" />{h('manual')}</Button>
            </div>}
        </section>
      </>}
    </div>
  </div>
}

function GameCard({entry,locale,match,onOpen}:{entry:CatalogEntry;locale:Locale;match:ReturnType<typeof matchCatalogTabs>;onOpen:()=>void}) {
  return <button type="button" onClick={onOpen} aria-label={hubText(locale,'details')+': '+entry.name} className="min-w-0 rounded-xl border border-hairline p-2 text-left transition-colors hover:bg-canvas-soft focus-visible:outline-2 focus-visible:outline-ink">
    <Artwork key={entry.id+JSON.stringify(entry.image)} entry={entry}/>
    <div className="space-y-1.5 px-1 py-2">
      <p className="truncate text-sm font-semibold">{entry.name}</p>
      {entry.referral ? <span className="inline-flex rounded-full border border-hairline px-2 py-0.5 text-[11px] font-medium text-muted">{hubText(locale,'referralBadge')}</span> : null}
      {entry.partner ? <span className="inline-flex rounded-full border border-hairline px-2 py-0.5 text-[11px] font-medium text-muted">{hubText(locale,entry.partner.paid?'sponsored':'partner')}</span> : null}
      <p className="flex items-center gap-1 truncate text-xs text-muted"><Globe className="size-3 shrink-0" />{new URL(entry.canonicalUrl).hostname}</p>
      <p className="line-clamp-2 break-words text-xs text-muted">{localizedText(entry.description,locale)}</p>
      {match.visible.length || match.archived.length ? <p className="text-xs font-medium">{match.visible.length ? hubText(locale,'added') : hubText(locale,'archived')}</p> : null}
    </div>
  </button>
}
