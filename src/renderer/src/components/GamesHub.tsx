import { useEffect, useLayoutEffect, useMemo, useState, useRef } from 'react'
import { Button } from '@heroui/react'
import { Gamepad2, Search, Plus, RefreshCw, ArrowLeft, X, Globe, Star, Library, Handshake, HeartHandshake, Play, Info, Leaf, Swords, Castle, Compass, Sprout, Timer, ArrowUpRight } from 'lucide-react'
import { marketplaceText } from '@shared/marketplace/text'
import { COMMUNITY_LINKS } from '@shared/catalog/community'
import { coverTheme } from '@shared/catalog/coverTheme'
import { ArtworkQueue } from '@shared/catalog/artworkQueue'
import { catalogSections, hubCategoryKeys, hubText, categoryLabel } from '@shared/catalog/hubView'
import { localizedText } from '@shared/catalog/search'
import { matchCatalogTabs } from '@shared/catalog/matching'
import { gameAccountPolicy } from '@shared/gameAccountPolicy'
import type { CatalogEntry } from '@shared/catalog/types'
import type { CatalogSnapshot, CatalogRefreshMode } from '@shared/catalog/status'
import type { Locale } from '@shared/types'
import { useAppStore } from '../store'

const artworkQueue = new ArtworkQueue()
const fallbackIcons = { pokemon: Leaf, tibia: Castle, strategy: Compass, simulation: Sprout, rpg: Swords, idle: Timer, generic: Gamepad2 }

function Artwork({ entry, eager = false, locale }: { entry: CatalogEntry; eager?: boolean; locale: Locale }) {
  const theme = coverTheme(entry)
  const FallbackIcon = fallbackIcons[theme]
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const digest = entry.image?.kind === 'asset' ? entry.image.sha256 : null
  useEffect(() => {
    if (!digest || !ref.current) return
    let cancelled = false
    let visible = eager
    let attempts = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let current: ReturnType<ArtworkQueue['acquire']> | undefined
    let finished = false
    const load = () => {
      if (cancelled || !visible || current || finished || attempts >= 2) return
      attempts++
      const task = artworkQueue.acquire(entry.id + ':' + digest, () => window.idleproject.getCatalogImage(entry.id))
      current = task
      void task.result.then(value => {
        if (cancelled || current !== task) return
        current = undefined
        task.release()
        if (value && /^data:image\/(png|jpeg|webp);base64,/.test(value)) {
          finished = true
          setSrc(value)
          setFailed(false)
        } else if (attempts < 2 && visible) {
          timer = setTimeout(load, 1000)
        } else if (attempts >= 2) {
          finished = true
          setFailed(true)
        }
      })
    }
    const observer = new IntersectionObserver(items => {
      visible = eager || items.some(item => item.isIntersecting)
      if (visible) load()
      else {
        clearTimeout(timer)
        if (current) { current.release(); current = undefined; attempts = Math.max(0, attempts - 1) }
      }
    }, { rootMargin: '160px' })
    observer.observe(ref.current)
    if (eager) load()
    return () => { cancelled = true; clearTimeout(timer); current?.release(); observer.disconnect() }
  }, [entry.id, digest, eager])
  return <div ref={ref} data-artwork-state={src ? 'loaded' : failed || !digest ? 'fallback' : 'pending'} className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden rounded-lg bg-field text-muted">
    {src ? <img src={src} alt="" draggable={false} className="absolute inset-0 size-full object-cover" onError={() => { setSrc(null); setFailed(true) }} /> :
      <div data-cover-theme={theme} className="hub-cover-fallback absolute inset-0 flex min-w-0 flex-col items-center justify-center gap-2 overflow-hidden px-4 text-center">
        <span className="hub-cover-emblem"><FallbackIcon className="size-8" aria-hidden="true"/></span>
        <span className="relative max-w-full truncate text-sm font-semibold">{entry.name}</span>
        {entry.categories[0] ? <span className="relative text-[10px] font-medium opacity-80">{categoryLabel(locale,entry.categories[0])}</span> : null}
        {failed ? <span className="relative text-[10px] opacity-75">{hubText(locale,'coverUnavailable')}</span> : null}
      </div>}
  </div>
}

function GameDetails({ entry, revision, locale, onBack, match }: { entry: CatalogEntry; revision: number; locale: Locale; onBack: () => void; match: ReturnType<typeof matchCatalogTabs> }) {
  const h = (key: Parameters<typeof hubText>[1]) => hubText(locale,key)
  const hasReferral = Boolean(entry.referral)
  const policy = gameAccountPolicy(entry.canonicalUrl)
  const launch = (referral: boolean) => useAppStore.getState().setDialog({id:'catalog-launch',entry,revision,referral})
  return <section data-game-details aria-label={h('details')} className="flex min-w-0 flex-col gap-5">
    <div className="flex items-center justify-between gap-2">
      <Button size="sm" variant="ghost" onPress={onBack}><ArrowLeft className="size-4" />{h('back')}</Button>
      <Button isIconOnly size="sm" variant="ghost" aria-label={h('closeDetails')} onPress={onBack}><X className="size-4" /></Button>
    </div>
    <div className="hub-detail-hero overflow-hidden rounded-2xl border border-hairline bg-canvas-soft p-4 md:p-5">
      <figure className="min-w-0">
        <Artwork key={entry.id+JSON.stringify(entry.image)} entry={entry} eager locale={locale}/>

      </figure>
      <div className="flex min-w-0 flex-col justify-center gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {entry.categories.map(key=><span key={key} className="rounded-full border border-hairline bg-canvas px-2.5 py-1 text-xs font-medium">{categoryLabel(locale,key)}</span>)}
          {entry.partner ? <span className="rounded-full border border-hairline bg-canvas px-2.5 py-1 text-xs font-medium">{h(entry.partner.paid?'sponsored':'partner')}</span> : null}
          {match.visible.length || match.archived.length ? <span className="rounded-full border border-hairline px-2.5 py-1 text-xs font-medium">{h(match.visible.length?'added':'archived')}</span> : null}
        </div>
        <h2 data-game-title tabIndex={-1} className="break-words text-3xl font-display leading-tight md:text-4xl">{entry.name}</h2>
        <p className="flex items-center gap-2 break-all text-sm text-muted"><Globe className="size-4 shrink-0" aria-hidden="true"/>{new URL(entry.canonicalUrl).hostname}</p>
        <div>
          <h3 className="mb-1 text-xs font-semibold">{h('aboutGame')}</h3>
          <p className="break-words text-sm leading-relaxed text-muted">{localizedText(entry.description,locale)}</p>
        </div>
        {entry.tags.length ? <div className="flex flex-wrap gap-1.5" aria-label={h('gameTags')}>{entry.tags.map(tag=><span key={tag} className="rounded-md bg-field px-2 py-1 text-[11px] text-muted">{tag}</span>)}</div> : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" data-primary-game-link onClick={()=>launch(false)} className="flex min-h-10 items-center justify-center gap-2 rounded-xl bg-foreground px-4 text-sm font-semibold text-background transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-ink"><Play className="size-4 shrink-0" aria-hidden="true"/>{h('playOfficial')}</button>
          {policy ? <a data-game-terms href={policy.terms} target="_blank" rel="noopener noreferrer" className="flex min-h-10 items-center justify-center gap-2 rounded-xl border border-hairline px-3 text-center text-sm font-medium hover:bg-canvas focus-visible:outline-2 focus-visible:outline-ink">{h('gameTerms')}<ArrowUpRight className="size-4 shrink-0" aria-hidden="true"/></a> : null}
          {hasReferral ? <button type="button" data-referral-game-link onClick={()=>launch(true)} className="min-h-10 rounded-xl border border-hairline px-3 text-sm font-medium hover:bg-canvas focus-visible:outline-2 focus-visible:outline-ink">{h('supportAction')}</button> : null}
        </div>
      </div>
    </div>
    <div className="hub-detail-panels">
      <section data-game-support className="flex min-w-0 flex-col gap-3 rounded-2xl border border-hairline bg-canvas-soft p-5" aria-label={h(hasReferral?'supportTitle':'openGame')}>
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-hairline bg-canvas">{hasReferral ? <HeartHandshake className="size-5" aria-hidden="true"/> : <Gamepad2 className="size-5" aria-hidden="true"/>}</div>
          <div className="min-w-0">
            <h3 className="text-base font-semibold">{h(hasReferral?'supportTitle':'openGame')}</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted">{h(hasReferral?'supportIntro':'launchNotice')}</p>
          </div>
        </div>
        {entry.referral ? <p className="break-words text-xs leading-relaxed text-muted">{localizedText(entry.referral.disclosure,locale)}</p> : null}
        {match.visible.length || match.archived.length ? <button type="button" data-existing-game-link onClick={()=>useAppStore.getState().setDialog({id:'catalog-open',entry,revision})} className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-hairline px-3 py-2 text-sm font-medium transition-colors hover:bg-canvas focus-visible:outline-2 focus-visible:outline-ink"><Library className="size-4" aria-hidden="true"/>{h('workspaceOpen')}</button>:null}
        <p className="text-center text-[11px] leading-relaxed text-muted">{h('launchNotice')}</p>
        {entry.referral ? <details className="border-t border-hairline pt-3 text-xs"><summary className="cursor-pointer font-medium text-muted">{h('supportDisclosure')}</summary><p className="mt-2 break-all select-text text-muted">{entry.referral.url}</p></details> : null}

      </section>
      <section data-game-info aria-label={h('gameInfo')} className="min-w-0 rounded-2xl border border-hairline p-5">
        <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold"><Info className="size-4" aria-hidden="true"/>{h('gameInfo')}</h3>
        <dl className="space-y-3 text-xs">
          {policy ? <div data-game-account-policy>
            <dt className="mb-1 font-medium">{h('gameAccountPolicy')}</dt>
            <dd className="text-muted">{h(policy.accountLimit === undefined ? 'gameSessionPolicy' : 'gameConfiguredPolicy')
              .replace('{sessions}', String(policy.limit)).replace('{accounts}', String(policy.accountLimit))}</dd>
            {policy.singlePage ? <dd className="mt-1 text-muted">{h('gameSinglePage')}</dd> : null}
          </div> : null}
          <div><dt className="mb-1 font-medium">{h('official')}</dt><dd className="break-all select-text text-muted">{entry.canonicalUrl}</dd></div>
          <div className="border-t border-hairline pt-3"><dt className="mb-1 font-medium">{h('reviewed')}</dt><dd className="text-muted">{entry.reviewedAt}</dd></div>
          <div className="border-t border-hairline pt-3"><dt className="mb-1 font-medium">{h('source')}</dt>{entry.sources.map(source=><dd key={source} className="mt-1 break-all select-text text-muted">{source}</dd>)}</div>
          {entry.partner ? <div className="border-t border-hairline pt-3"><dt className="mb-1 font-medium">{h(entry.partner.paid?'sponsored':'partner')}</dt><dd className="break-words text-muted">{localizedText(entry.partner.disclosure,locale)}</dd></div> : null}
        </dl>
      </section>
    </div>
  </section>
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
  const hubRef = useRef<HTMLDivElement>(null)
  const previousScroll = useRef(0)
  const previousGame = useRef<string | null>(null)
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
  const detailId = detail?.id
  useLayoutEffect(() => {
    if (!hubRef.current) return
    if (detailId) {
      hubRef.current.scrollTop=0
      hubRef.current.querySelector<HTMLElement>('[data-game-title]')?.focus({preventScroll:true})
    } else if (previousGame.current) {
      hubRef.current.scrollTop=previousScroll.current
      const card = [...hubRef.current.querySelectorAll<HTMLButtonElement>('[data-game-id]')].find(el=>el.dataset.gameId===previousGame.current)
      ;(card ?? searchRef.current)?.focus({preventScroll:true})
      previousGame.current=null
    }
  }, [detailId])
  const openDetails = (entry: CatalogEntry) => {
    previousScroll.current=hubRef.current?.scrollTop ?? 0
    previousGame.current=entry.id
    setSelected(entry.id)
  }
  const closeDetails = () => setSelected(null)
  const match = (entry: CatalogEntry) => matchCatalogTabs(entry, snapshot.tabs)
  const categoryName = (key: string) => categoryLabel(locale,key)
  return <div ref={hubRef} id="games-hub" className="h-full overflow-y-auto bg-canvas" aria-label={h('title')} onKeyDown={event => { if (detail && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeDetails() } }}>
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-7 md:px-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted"><Library className="size-4" /> IdleProject</div>
          <h1 className="font-display text-3xl">{h('title')}</h1>
          <p className="mt-1 text-sm text-muted">{h('subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" isDisabled={busy} onPress={() => refresh('manual')} aria-label={h('refresh')}><RefreshCw className="size-4" />{h('refresh')}</Button>
          <Button size="sm" variant="secondary" data-marketplace-open onPress={()=>useAppStore.getState().setPage('mods','marketplace')}>{marketplaceText(locale,'open')}</Button>
          <Button size="sm" onPress={manual}><Plus className="size-4" />{h('manual')}</Button>
        </div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas-soft px-4 py-3 text-xs text-muted">
        <span role="status" aria-live="polite">{busy ? h(data ? 'checking' : 'loading') : failed || data?.error ? h(data ? 'error' : 'catalogUnavailable') : h('ready')}{catalog ? ' · '+h('revision')+' '+catalog.revision : ''}</span>
        {Object.values(snapshot.accounts).some(account => account.status === 'running') ? <span>{h('background')}</span> : null}
      </div>
      {detail ? <GameDetails entry={detail} revision={data!.catalog.revision} locale={locale} match={match(detail)} onBack={closeDetails}/> : <>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-48 flex-1 items-center gap-2 rounded-lg bg-field px-3"><Search className="size-4 text-muted" /><input ref={searchRef} aria-label={h('search')} placeholder={h('search')} value={query} maxLength={256} onChange={event=>setQuery(event.target.value)} className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none focus-visible:ring-1 focus-visible:ring-ink" /></div>
          <select aria-label={h('filter')} value={effectiveCategory} onChange={event=>setCategory(event.target.value)} className="h-9 max-w-56 rounded-lg bg-field px-3 text-sm text-foreground"><option value="">{h('categoryAll')}</option>{categories.map(key=><option key={key} value={key}>{categoryName(key)}</option>)}</select>
          {query || effectiveCategory ? <Button size="sm" variant="ghost" onPress={()=>{setQuery('');setCategory('')}}>{h('clear')}</Button> : null}
        </div>
        {sections.partners.length > 0 ? <section aria-label={h('partners')}><div className="mb-3"><h2 className="flex items-center gap-2 text-sm font-semibold"><Handshake className="size-4" />{h('partners')}</h2><p className="mt-1 text-xs text-muted">{h('partnerInfo')}</p></div><div className="hub-grid">{sections.partners.map(entry=><GameCard key={entry.id} entry={entry} locale={locale} match={match(entry)} onOpen={()=>openDetails(entry)} />)}</div></section> : null}
        {sections.featured.length > 0 ? <section><h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Star className="size-4" />{h('featured')}</h2><div className="hub-grid">{sections.featured.map(entry=><GameCard key={entry.id} entry={entry} locale={locale} match={match(entry)} onOpen={()=>openDetails(entry)} />)}</div></section> : null}
        {(!sections.all.length || sections.all.length > sections.featured.length) ? <section aria-label={h('all')}>
          <h2 className="mb-3 text-sm font-semibold">{h('all')} <span className="ml-1 font-normal text-muted">{sections.all.length}</span></h2>
          {sections.all.length ? <div className="hub-grid">{sections.all.map(entry=><GameCard key={entry.id} entry={entry} locale={locale} match={match(entry)} onOpen={()=>openDetails(entry)} />)}</div> :
            <div className="flex min-h-52 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-hairline px-5 text-center">
              <Gamepad2 className="size-9 text-muted" /><p className="text-sm font-medium">{busy && !data ? h('loading') : !data ? h('catalogUnavailable') : query || effectiveCategory ? h('noResults') : h('empty')}</p>
              <p className="text-xs text-muted">{h('manualHint')}</p><Button size="sm" variant="secondary" onPress={manual}><Plus className="size-4" />{h('manual')}</Button>
            </div>}
        </section> : null}
        <CommunityPanel locale={locale}/>
      </>}
    </div>
  </div>
}

function CommunityPanel({locale}:{locale:Locale}) {
  const h=(key:Parameters<typeof hubText>[1])=>hubText(locale,key)
  const [feedback,setFeedback]=useState('')
  const copy=async(url:string)=>{
    try{await navigator.clipboard.writeText(url);setFeedback(h('communityCopied'))}
    catch{setFeedback(h('communityCopyFailed'))}
  }
  return <section data-community-panel className="rounded-xl border border-hairline bg-canvas-soft p-4 space-y-3">
    <h2 className="flex items-center gap-2 text-sm font-semibold"><Handshake className="size-4" aria-hidden="true"/>{h('communityTitle')}</h2>
    <p className="text-xs leading-relaxed text-muted">{h('communityInfo')}</p>
    <p className="text-xs leading-relaxed text-muted">{h('communityPublic')}</p>
    <div className="flex flex-wrap gap-2">
      <a data-community-link="suggest" href={COMMUNITY_LINKS.suggest} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-lg border border-hairline bg-canvas px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ink">{h('communitySuggest')}<ArrowUpRight className="size-4" aria-hidden="true"/></a>
      <a data-community-link="partner" href={COMMUNITY_LINKS.partner} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-lg border border-hairline bg-canvas px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ink">{h('communityPartner')}<ArrowUpRight className="size-4" aria-hidden="true"/></a>
    </div>
    <details className="text-xs"><summary className="cursor-pointer text-muted">{h('communityLinks')}</summary>
      {(['suggest','partner'] as const).map(kind=><div key={kind} className="mt-2 flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 break-all select-text text-muted">{COMMUNITY_LINKS[kind]}</span><Button size="sm" variant="ghost" onPress={()=>void copy(COMMUNITY_LINKS[kind])}>{h('communityCopy')}</Button></div>)}
      <p role="status" aria-live="polite" className="mt-2 text-muted">{feedback}</p>
    </details>
  </section>
}

function GameCard({entry,locale,match,onOpen}:{entry:CatalogEntry;locale:Locale;match:ReturnType<typeof matchCatalogTabs>;onOpen:()=>void}) {
  return <button data-game-id={entry.id} type="button" onClick={onOpen} aria-label={hubText(locale,'details')+': '+entry.name} className="min-w-0 rounded-xl border border-hairline p-2 text-left transition-colors hover:bg-canvas-soft focus-visible:outline-2 focus-visible:outline-ink">
    <Artwork key={entry.id+JSON.stringify(entry.image)} entry={entry} locale={locale}/>
    <div className="space-y-1.5 px-1 py-2">
      <p className="truncate text-sm font-semibold">{entry.name}</p>
      {entry.partner ? <span className="inline-flex rounded-full border border-hairline px-2 py-0.5 text-[11px] font-medium text-muted">{hubText(locale,entry.partner.paid?'sponsored':'partner')}</span> : null}
      <p className="flex items-center gap-1 truncate text-xs text-muted"><Globe className="size-3 shrink-0" />{new URL(entry.canonicalUrl).hostname}</p>
      <p className="line-clamp-2 break-words text-xs text-muted">{localizedText(entry.description,locale)}</p>
      {match.visible.length || match.archived.length ? <p className="text-xs font-medium">{match.visible.length ? hubText(locale,'added') : hubText(locale,'archived')}</p> : null}
    </div>
  </button>
}
