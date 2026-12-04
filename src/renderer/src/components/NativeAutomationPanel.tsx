import type {Locale} from '@shared/types'
import {NATIVE_AUTOMATION_KEYS,nativeAutomationText,type NativeAutomation} from '@shared/extensions/nativeAutomation'
export function NativeAutomationPanel({state,locale}:{state:NativeAutomation|null;locale:Locale}){
 const t=(k:Parameters<typeof nativeAutomationText>[1])=>nativeAutomationText(locale,k)
 return <section data-testid="native-automation" className="space-y-3">
  <header><h3 className="text-sm font-semibold">{t('title')}</h3><p className="mt-1 text-xs text-muted">{t('notice')}</p></header>
  <div className="grid gap-2 sm:grid-cols-2">
   {NATIVE_AUTOMATION_KEYS.map((key,index)=><div key={key} className="flex items-center justify-between gap-2 rounded-lg border border-default-200 bg-canvas-soft p-3"><span className="text-xs font-medium">{t(key)}{index<2?<span className="ml-1 text-xs text-muted">({t('vip')})</span>:null}</span><span data-native-setting={key} data-state={state?String(state[key]):'unknown'} className={state?.[key]?'text-xs font-semibold text-green-500':'text-xs text-muted'}>{t(!state?'unknown':state[key]?'on':'off')}</span></div>)}
  </div>
 </section>
}
