import { useState } from 'react'
import type { Locale } from '@shared/types'
import type { CompanionHud } from '@shared/extensions/companion'
import { inventoryText } from '@shared/extensions/inventoryText'
import { chromeAriaLocale } from '@shared/i18n'
import { Package } from 'lucide-react'

export function InventoryMarket({hud,capture,locale,demo,automatic=false,automaticMarket=false,catalogEnabled=false,section='inventory'}:{catalogEnabled?:boolean;automaticMarket?:boolean;section?:'inventory'|'market';automatic?:boolean;hud:CompanionHud|null|undefined;capture:CompanionHud|null;locale:Locale;demo:boolean}){
 const [marketView,setMarketView]=useState<'history'|'catalog'>('history')
 const t=(key:Parameters<typeof inventoryText>[1])=>inventoryText(locale,key)
 const fmt=(n:number)=>new Intl.NumberFormat(chromeAriaLocale(locale)).format(n)
 const invCaptured=!!capture?.inventory&&capture.inventory.status!=='unavailable'&&(!hud?.inventory||hud.inventory.status==='unavailable')
 const marketCaptured=!!capture?.market&&capture.market.status!=='unavailable'&&(!hud?.market||hud.market.status==='unavailable')
 const inventory=demo?{status:'partial' as const,rows:[{name:'Potion',quantity:25,sprite:undefined},{name:'Poké Ball',quantity:100,sprite:undefined}]}:invCaptured?capture?.inventory:hud?.inventory
 const market=demo?{status:'partial' as const,rows:[{name:'Potion × 3',gold:1200,unit:undefined,sprite:undefined},{name:'Poké Ball × 10',gold:850,unit:undefined,sprite:undefined}]}:marketCaptured?capture?.market:hud?.market
 const sections=[{key:'inventory',title:t('inventory'),column:t('quantity'),captured:invCaptured,status:inventory?.status??'unavailable',rows:inventory?.rows.map(r=>({name:r.name,value:r.quantity,sprite:r.sprite,unit:false}))??[]},{key:'market',title:t('market'),column:t('gold'),captured:marketCaptured,status:market?.status??'unavailable',rows:market?.rows.map(r=>({name:r.name,value:r.gold,sprite:r.sprite,unit:r.unit===true}))??[]}] as const
 return <div className="flex h-full min-h-0 flex-col gap-3" data-testid="inventory-market">
   {sections.map(s=><section key={s.key} data-testid={s.key+'-slice'} data-status={s.status} data-captured={s.captured} className={s.key===section?'flex min-h-0 flex-1 flex-col rounded-lg border border-default-200 p-3':'hidden'}>
     <h3 className="font-semibold">{s.title}</h3>
     {s.key==='market'&&catalogEnabled?<nav className="mt-2 flex gap-1" aria-label={t('market')}>
       {(['history','catalog'] as const).map(key=><button type="button" key={key} data-market-section={key} aria-pressed={marketView===key} onClick={()=>setMarketView(key)} className={'rounded px-2.5 py-1.5 text-xs font-medium '+(marketView===key?'bg-default-200':'text-muted hover:bg-default-100')}>{t(key)}</button>)}
     </nav>:null}
     {s.key==='market'&&catalogEnabled&&marketView==='catalog'?<div data-testid="catalog-slice" data-status={hud?.catalog?.status??'unavailable'} className="flex min-h-0 flex-1 flex-col">
       <p className="mt-2 text-xs text-muted">{t('catalogHelp')}{hud?.marketAgeSeconds!==undefined?' · '+t('sampleAge')+': '+hud.marketAgeSeconds+'s':''}</p>
       {!hud?.catalog?.rows.length?<p className="mt-2 text-xs text-muted">{t('unavailable')}</p>:<div className="mt-2 min-h-0 flex-1 overflow-auto"><table className="w-full text-sm"><thead className="sticky top-0 bg-canvas"><tr className="text-left text-xs text-muted"><th className="p-2">{t('item')}</th><th className="p-2 text-right">{t('catalogPrice')}</th></tr></thead><tbody>{hud.catalog.rows.map((r,i)=><tr key={i} className="border-t border-default-200"><td className="p-2"><p>{r.name}</p><small className="text-muted">{t(r.kind==='item'?'catalogItem':'catalogSpecies')}</small></td><td className="p-2 text-right tabular-nums">{fmt(r.gold)}</td></tr>)}</tbody></table></div>}
     </div>:<>
     <p className="mt-1 text-xs text-muted">{demo?t('demo'):s.captured?t('captured'):t(s.status)}</p>
     {s.key==='market'?<p className="mt-1 text-xs text-muted">{automaticMarket?t('marketHistory')+(hud?.marketAgeSeconds!==undefined&&!demo?' · '+t('sampleAge')+': '+hud.marketAgeSeconds+'s':''):automatic?t('automaticMarket'):t('marketHelp')}</p>:<p className="mt-1 text-xs text-muted">{automatic?t('automaticInventory'):t('inventoryHelp')}{automatic&&!demo&&hud?.inventoryAgeSeconds!==undefined?' · '+t('sampleAge')+': '+hud.inventoryAgeSeconds+'s':''}</p>}
     {s.rows.length?<div className="mt-2 min-h-0 flex-1 overflow-auto"><table className="w-full text-sm"><thead className="sticky top-0 bg-canvas"><tr className="text-left text-xs text-muted"><th className="p-2">{t('item')}</th><th className="p-2 text-right">{s.column}</th></tr></thead><tbody>{s.rows.map((r,i)=><tr key={i} className="border-t border-default-200"><td className="p-2"><div className="flex items-center gap-2">{r.sprite?<img className="size-8 shrink-0 object-contain [image-rendering:pixelated]" src={r.sprite} alt="" data-testid="item-sprite"/>:<Package className="size-6 shrink-0 text-muted" aria-hidden="true"/>}<span className="break-words">{r.name}</span></div></td><td className="p-2 text-right tabular-nums">{fmt(r.value)}{r.unit?<small className="block text-muted">{t('unit')}</small>:s.key==='market'?<small className="block text-muted">{t('total')}</small>:null}</td></tr>)}</tbody></table></div>:null}
     </>}
   </section>)}
 </div>
}
