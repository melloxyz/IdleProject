import type { Locale } from '@shared/types'
import type { CompanionHud } from '@shared/extensions/companion'
import { inventoryText } from '@shared/extensions/inventoryText'
import { chromeAriaLocale } from '@shared/i18n'

export function InventoryMarket({hud,locale,demo}:{hud:CompanionHud|null|undefined;locale:Locale;demo:boolean}){
 const t=(key:Parameters<typeof inventoryText>[1])=>inventoryText(locale,key)
 const fmt=(n:number)=>new Intl.NumberFormat(chromeAriaLocale(locale)).format(n)
 const inventory=demo?{status:'partial' as const,rows:[{name:'Potion',quantity:25},{name:'Poké Ball',quantity:100}]}:hud?.inventory
 const market=demo?{status:'partial' as const,rows:[{name:'Potion × 3',gold:1200},{name:'Poké Ball × 10',gold:850}]}:hud?.market
 const sections=[{key:'inventory',title:t('inventory'),column:t('quantity'),status:inventory?.status??'unavailable',rows:inventory?.rows.map(r=>({name:r.name,value:r.quantity}))??[]},{key:'market',title:t('market'),column:t('gold'),status:market?.status??'unavailable',rows:market?.rows.map(r=>({name:r.name,value:r.gold}))??[]}] as const
 return <div className="flex flex-col gap-3" data-testid="inventory-market">
   {sections.map(s=><section key={s.key} data-testid={s.key+'-slice'} data-status={s.status} className="rounded-lg border border-default-200 p-3">
     <h3 className="font-semibold">{s.title}</h3>
     <p className="mt-1 text-xs text-muted">{demo?t('demo'):t(s.status)}</p>
     {s.key==='market'?<p className="mt-1 text-xs text-muted">{t('marketHelp')}</p>:null}
     {s.rows.length?<div className="mt-2 max-h-64 overflow-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-muted"><th className="p-2">{t('item')}</th><th className="p-2 text-right">{s.column}</th></tr></thead><tbody>{s.rows.map((r,i)=><tr key={i} className="border-t border-default-200"><td className="break-words p-2">{r.name}</td><td className="p-2 text-right tabular-nums">{fmt(r.value)}</td></tr>)}</tbody></table></div>:null}
   </section>)}
 </div>
}
