import type { Locale } from '@shared/types'
import type { HuntMetricKey } from '@shared/extensions/dynamicDashboard'
import type { HuntSnapshot } from '@shared/extensions/hunt'
import { huntText } from '@shared/extensions/huntText'
import { chromeAriaLocale } from '@shared/i18n'
import { Clock3,Coins,Crosshair,Target,TrendingUp,Zap } from 'lucide-react'

export function HuntDashboard({hunt,locale,metrics,demo=false,expired=false,compact=false}:{compact?:boolean;hunt:HuntSnapshot|null;locale:Locale;metrics:readonly HuntMetricKey[];demo?:boolean;expired?:boolean}){
  const t=(key:Parameters<typeof huntText>[1])=>huntText(locale,key)
  const fmt=(v:number|null|undefined)=>v==null?'—':new Intl.NumberFormat(chromeAriaLocale(locale),{maximumFractionDigits:1}).format(v)
  const elapsed=hunt?.elapsedSeconds
  const clock=elapsed==null?'—':[Math.floor(elapsed/3600),Math.floor(elapsed/60)%60,elapsed%60].map(v=>String(v).padStart(2,'0')).join(':')
  const cards=[{key:'trainer',icon:TrendingUp},{key:'pokemon',icon:Zap},{key:'profit',icon:Coins},{key:'kills',icon:Crosshair},{key:'captures',icon:Target}] as const
  return <section data-testid="hunt-analyzer" data-hunt-status={expired?'stale':hunt?.status??'unavailable'} data-demo={demo} className={'flex flex-col '+(compact?'gap-1.5':'gap-3')}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className={compact?'text-sm font-semibold':'text-lg font-semibold'}>{t('title')}</h3>
      <span className="rounded-full border border-default-200 px-3 py-1 text-xs">{t(hunt?.activity??'unknown')}</span>
    </div>
    <p role="status" className="text-xs text-muted">{demo?t('demoNotice'):expired?t('expired'):t(hunt?.status??'unavailable')}</p>
    <div className={compact?'grid grid-cols-[repeat(auto-fit,minmax(min(100%,128px),1fr))] gap-2':'grid grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-3'}>
      <div className={'rounded-lg border border-default-200 bg-canvas-soft '+(compact?'p-2':'p-3')}>
        <div className="flex items-center gap-2 text-muted"><Clock3 className="size-4"/><span className="text-xs">{t('elapsed')}</span></div>
        <p data-hunt-value="elapsed" className="mt-2 text-xl font-semibold tabular-nums">{clock}</p>
        <p className="mt-1 text-xs text-muted">{t('snapshot')}</p>
      </div>
      {metrics.map(key=>cards.find(c=>c.key===key)!).map(({key,icon:Icon})=>{
        const metric=hunt?.[key]
        return <div key={key} className={'rounded-lg border border-default-200 bg-canvas-soft '+(compact?'p-2':'p-3')}>
          <div className="flex items-center gap-2 text-muted"><Icon className="size-4"/><span className="text-xs">{t(key)}</span></div>
          <p data-hunt-value={key} className={'mt-2 text-xl font-semibold tabular-nums break-words '+(key==='profit'&&metric?.total!=null?(metric.total<0?'text-red-500':metric.total>0?'text-emerald-500':''):'')}>{fmt(metric?.total)}</p>
          <p data-hunt-rate={key} className="mt-1 text-xs text-muted tabular-nums">{fmt(metric?.perHour)}{metric?.perHour!=null?t('hour'):''}</p>
        </div>
      })}
    </div>
    {!compact?<p className="text-xs text-muted">{demo?t('demoNotice'):t('source')}</p>:null}
  </section>
}
