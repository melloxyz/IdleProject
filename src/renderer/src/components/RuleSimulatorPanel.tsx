import {useState} from 'react'
import type {Locale} from '@shared/types'
import {makeSyntheticScenario,simulateRule,type SimulationRule,type SyntheticScenario,type SimulationResult} from '@shared/extensions/ruleSimulator'
import {simulatorText,simulatorReason} from '@shared/extensions/simulatorText'
const defaults={quantity:'2',limitPrice:'100',maxTotalGold:'1000',maxTotalQuantity:'10',feeBps:'250',maxAgeMs:'5000',cooldownMs:'2000',maxActionsPerMinute:'4',gold:'2000',holdings:'10'}
type Field=keyof typeof defaults
const fields:readonly Field[]=['quantity','limitPrice','maxTotalGold','maxTotalQuantity','feeBps','maxAgeMs','cooldownMs','maxActionsPerMinute','gold','holdings']
const num=(value:string)=>/^[0-9]{1,13}$/.test(value)?Number(value):NaN
export function RuleSimulatorPanel({locale}:{locale:Locale}){
 const t=(key:Parameters<typeof simulatorText>[1])=>simulatorText(locale,key)
 const [form,setForm]=useState(defaults),[side,setSide]=useState<SimulationRule['side']>('buy'),[asset,setAsset]=useState('fixture-ball')
 const [output,setOutput]=useState<{scenario:SyntheticScenario;result:SimulationResult}|null>(null)
 const control='w-full rounded-md border border-default-200 bg-canvas px-2 py-1.5 text-xs'
 const execute=()=>{
  const values=Object.fromEntries(fields.map(k=>[k,num(form[k])])) as Record<Field,number>
  const {gold,holdings,...limits}=values
  const scenario=makeSyntheticScenario({asset,currency:'gold',side,...limits},{gold,quantity:holdings})
  setOutput({scenario,result:simulateRule(scenario)})
 }
 const fmt=(n:number|null|undefined)=>n==null?'–':new Intl.NumberFormat(locale==='pt'?'pt-BR':locale).format(n)
 return <section data-testid="rule-simulator" className="space-y-3">
  <header><h3 className="text-sm font-semibold">{t('title')}</h3><p className="mt-1 text-xs text-muted">{t('notice')}</p></header>
  <form onSubmit={e=>{e.preventDefault();execute()}} className="rounded-lg border border-default-200 bg-canvas-soft p-3">
   <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,140px),1fr))] gap-2">
    <label className="space-y-1 text-xs text-muted">{t('asset')}<select className={control} value={asset} onChange={e=>{setAsset(e.target.value);setOutput(null)}}><option value="fixture-ball">{t('ball')}</option><option value="fixture-stone">{t('stone')}</option></select></label>
    <label className="space-y-1 text-xs text-muted">{t('side')}<select className={control} value={side} onChange={e=>{setSide(e.target.value==='sell'?'sell':'buy');setOutput(null)}}><option value="buy">{t('buy')}</option><option value="sell">{t('sell')}</option></select></label>
    {fields.map(key=><label key={key} className="space-y-1 text-xs text-muted">{t(key)}<input data-sim-field={key} className={control} inputMode="numeric" maxLength={13} value={form[key]} onChange={e=>{setForm(old=>({...old,[key]:e.target.value}));setOutput(null)}}/></label>)}
   </div>
   <button type="submit" data-sim-run className="mt-3 rounded-md bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500 focus-visible:outline focus-visible:outline-2">{t('run')}</button>
  </form>
  {output?.result.status==='invalid'?<p role="alert" data-sim-invalid className="text-xs text-muted">{t('invalid')}</p>:null}
  {output?.result.status==='simulated'?<div data-sim-result className="space-y-3">
   <div className="grid grid-cols-3 gap-2">{([[t('finalGold'),output.result.gold],[t('finalQuantity'),output.result.quantity],[t('actions'),output.result.audit.filter(row=>row.reason==='simulated').length]] as const).map(([label,value])=><div key={label} className="rounded-lg border border-default-200 p-2"><p className="text-xs text-muted">{label}</p><p className="text-lg font-semibold tabular-nums" data-sim-summary={label}>{fmt(value)}</p></div>)}</div>
   <h4 className="text-xs font-semibold">{t('audit')}</h4>
   <div className="overflow-x-auto rounded-lg border border-default-200"><table className="w-full text-left text-xs"><thead className="bg-canvas-soft text-muted"><tr>{(['time','price','reason','fee','net'] as const).map(key=><th key={key} className="p-2 font-medium">{t(key)}</th>)}</tr></thead><tbody>{output.result.audit.map((row,i)=>{const event=output.scenario.events[i];return <tr key={i} data-sim-reason={row.reason} className="border-t border-default-200"><td className="p-2 tabular-nums">{row.at/1000}</td><td className="p-2 tabular-nums">{fmt(event.kind==='quote'?event.unitPrice:null)}</td><td className="p-2">{simulatorReason(locale,row.reason)}</td><td className="p-2 tabular-nums">{fmt(row.fee)}</td><td className="p-2 tabular-nums">{fmt(row.net)}</td></tr>})}</tbody></table></div>
   {output.result.stopped?<p className="text-xs text-muted">{t('stop')}</p>:null}
  </div>:null}
 </section>
}
