import type {Locale} from '@shared/types'
import {NATIVE_AUTOMATION_KEYS,nativeAutomationText,type NativeAutomation,type NativeAutomationKey,type AutomationOutcome} from '@shared/extensions/nativeAutomation'
export function NativeAutomationPanel({state,locale,controls=false,vip=null,busy=false,outcome,onChange}:{state:NativeAutomation|null;locale:Locale;controls?:boolean;vip?:true|null;busy?:boolean;outcome?:AutomationOutcome;onChange?:(key:NativeAutomationKey,desired:boolean,expected:boolean)=>void}){
 const t=(k:Parameters<typeof nativeAutomationText>[1])=>nativeAutomationText(locale,k)
 return <section data-testid="native-automation" className="space-y-3">
  <header><h3 className="text-sm font-semibold">{t('title')}</h3><p className="mt-1 text-xs text-muted">{t(controls?'controlNotice':'notice')}</p></header>
  {controls&&vip!==true?<p className="text-xs text-muted">{t('vipUnknown')}</p>:null}
  <div className="grid gap-2 sm:grid-cols-2">
   {NATIVE_AUTOMATION_KEYS.map((key,index)=><div key={key} className="flex items-center justify-between gap-2 rounded-lg border border-default-200 bg-canvas-soft p-3"><span className="text-xs font-medium">{t(key)}{index<2?<span className="ml-1 text-xs text-muted">({t('vip')})</span>:null}</span><div className="flex shrink-0 items-center gap-2"><span data-native-setting={key} data-state={state?String(state[key]):'unknown'} className={state?.[key]?'text-xs font-semibold text-green-500':'text-xs text-muted'}>{t(!state?'unknown':state[key]?'on':'off')}</span>{controls?<button type="button" role="switch" aria-label={t(key)} aria-checked={state?.[key]??false} data-native-control={key} disabled={busy||!state||!onChange||index<2&&!state[key]&&vip!==true} onClick={()=>{if(state)onChange?.(key,!state[key],state[key])}} className={'relative h-5 w-9 shrink-0 rounded-full border border-default-200 transition-colors disabled:opacity-40 focus-visible:outline focus-visible:outline-2 '+(state?.[key]?'bg-green-600':'bg-default-200')}><span className={'absolute left-0.5 top-0.5 size-3.5 rounded-full bg-white shadow transition-transform '+(state?.[key]?'translate-x-[15px]':'translate-x-0')}/></button>:null}</div></div>)}
  </div>
  {controls&&outcome?<p role="status" data-automation-outcome={outcome} className="rounded-md border border-default-200 p-2 text-xs text-muted">{t(outcome)}</p>:null}
 </section>
}
