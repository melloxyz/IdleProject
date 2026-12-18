import { useEffect, useMemo, useState } from 'react'
import { Activity, ChevronDown, ChevronRight, Cpu, MemoryStick, Monitor, Server } from 'lucide-react'
import { Button } from '@heroui/react'
import { compareDashboardRows, dashboardFreshness, historySummary, projectDashboard, type DashboardMetric, type DashboardRange, type DashboardSort } from '@shared/performanceDashboard'
import { performanceText, type PerformanceKey } from '@shared/performanceText'
import type { MetricState, MetricsPayload } from '@shared/metricsAccounting'
import type { Locale } from '@shared/types'
import { useAppStore } from '../../store'
import { CachePanel } from './CachePanel'

type Translate=(key:PerformanceKey)=>string
type Format=(value:number|null,metric:DashboardMetric)=>string
type Model=ReturnType<typeof projectDashboard>
const card='min-w-0 rounded-xl border border-hairline bg-canvas p-3'
const control='min-w-0 rounded-md border border-hairline bg-field px-2 py-1.5 text-sm text-foreground focus-visible:outline focus-visible:outline-2'
const pageSize=50
const bucketKeys=['main','shell','utility','gpu','account','shared','unattributed'] as const
const statusKeys=['measured','shared','warmup','stale','unavailable','closed'] as const

function useFreshMetrics(){
  const payload=useAppStore(s=>s.metrics)
  const received=useAppStore(s=>s.metricsReceivedAt)
  const paused=useAppStore(s=>s.metricsPaused)
  const [visible,setVisible]=useState(()=>!document.hidden)
  const [expired,setExpired]=useState<number|null>(null)
  useEffect(()=>{
    const change=()=>setVisible(!document.hidden)
    document.addEventListener('visibilitychange',change)
    return()=>document.removeEventListener('visibilitychange',change)
  },[])
  useEffect(()=>{
    if(!visible||paused||received===null)return
    const timeout=window.setTimeout(()=>setExpired(received),Math.max(0,3000-(performance.now()-received)))
    return()=>window.clearTimeout(timeout)
  },[received,visible,paused])
  const freshness=dashboardFreshness(received,performance.now(),visible&&!paused)
  const state:ReturnType<typeof dashboardFreshness>=visible&&!paused&&received!==null&&expired===received?'stale':freshness
  return {state,payload:state==='live'?payload:null,last:payload?.at??null} as const
}

function HistoryChart({payload,range,metric,tr,format}:{payload:MetricsPayload|null;range:DashboardRange;metric:DashboardMetric;tr:Translate;format:Format}){
  const summary=useMemo(()=>historySummary(payload?.history??[],payload?.monotonicMs??0,range,metric),[payload,range,metric])
  const end=payload?.monotonicMs??0
  const max=Math.max(summary.peak??0,metric==='cpu'?0.01:1)
  const x=(time:number)=>8+(time-(end-range*1000))/(range*1000)*304
  const y=(value:number)=>78-value/max*68
  return <section className={card} aria-label={tr(metric)}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{tr(metric)}</h3><span className="text-xs text-muted">{format(summary.peak,metric)}</span></div>
    <svg viewBox="0 0 320 90" className="mt-2 h-24 w-full" aria-hidden="true">
      {[10,44,78].map(line=><line key={line} x1="8" x2="312" y1={line} y2={line} stroke="currentColor" opacity=".12"/>)}
      {summary.segments.map(segment=>segment.length===1?<circle key={segment[0].time} cx={x(segment[0].time)} cy={y(segment[0].value)} r="2" fill="currentColor" className="text-signal"/>:<polyline key={segment[0].time} points={segment.map(p=>x(p.time)+','+y(p.value)).join(' ')} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className="text-signal"/>)}
    </svg>
    <div className="flex justify-between text-xs text-muted"><span>{range}s</span><span>{tr('current')}</span></div>
    <dl className="mt-3 grid grid-cols-3 gap-2 text-xs tabular-nums">
      {(['current','average','peak'] as const).map(key=><div key={key}><dt className="text-muted">{tr(key)}</dt><dd className="font-medium">{format(summary[key],metric)}</dd></div>)}
    </dl>
    <p className="mt-2 text-xs text-muted">{tr('samples')}: {summary.validCount}/{summary.totalCount}{summary.validCount===0?' · '+tr('noData'):''}</p>
  </section>
}

function Pager({index,count,onChange,tr}:{index:number;count:number;onChange:(n:number)=>void;tr:Translate}){
  if(count<=1)return null
  return <div className="flex items-center justify-end gap-2 pt-2 text-xs">
    <Button size="sm" variant="secondary" isDisabled={index===0} onPress={()=>onChange(index-1)}>{tr('previous')}</Button>
    <span>{tr('page')} {index+1}/{count}</span>
    <Button size="sm" variant="secondary" isDisabled={index+1>=count} onPress={()=>onChange(index+1)}>{tr('next')}</Button>
  </div>
}

function GamesTable({model,locale,tr,format}:{model:Model;locale:Locale;tr:Translate;format:Format}){
  const [query,setQuery]=useState('')
  const [filter,setFilter]=useState<MetricState|'all'>('all')
  const [sort,setSort]=useState<DashboardSort>('name')
  const [direction,setDirection]=useState<'asc'|'desc'>('asc')
  const [expanded,setExpanded]=useState<Set<string>>(()=>new Set())
  const [page,setPage]=useState(0)
  const compare=useMemo(()=>compareDashboardRows(sort,direction,locale),[sort,direction,locale])
  const filtered=useMemo(()=>{
    const needle=query.trim().toLocaleLowerCase(locale)
    const matches=(name:string)=>name.toLocaleLowerCase(locale).includes(needle)
    return model.groups.flatMap(g=>{
      const gameMatch=matches(g.name)
      const accounts=g.accounts.filter(a=>(filter==='all'||a.state===filter)&&(gameMatch||matches(a.name))).sort(compare)
      return (accounts.length||filter==='all'&&gameMatch)?[{...g,accounts}]:[]
    }).sort((a,b)=>compare({...a,state:a.partial?'unavailable':'measured'},{...b,state:b.partial?'unavailable':'measured'}))
  },[model.groups,query,filter,compare,locale])
  const rows=filtered.flatMap(g=>[{kind:'group' as const,g},...(expanded.has(g.id)?g.accounts.map(a=>({kind:'account' as const,g,a})):[])])
  const pages=Math.max(1,Math.ceil(rows.length/pageSize)), index=Math.min(page,pages-1)
  const toggle=(id:string)=>{setExpanded(previous=>{const next=new Set(previous);if(next.has(id))next.delete(id);else next.add(id);return next});setPage(0)}
  return <section className={card}>
    <h2 className="text-base font-semibold">{tr('games')}</h2>
    <p className="mt-1 text-xs text-muted">{tr('sharedNote')}</p>
    <div className="my-3 flex flex-wrap gap-2">
      <input className={control+' flex-1'} type="search" aria-label={tr('search')} placeholder={tr('search')} value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/>
      <select className={control} aria-label={tr('filter')} value={filter} onChange={e=>{setFilter(e.target.value as MetricState|'all');setPage(0)}}>{(['all',...statusKeys] as const).map(k=><option key={k} value={k}>{tr(k)}</option>)}</select>
      <select className={control} aria-label={tr('sort')} value={sort} onChange={e=>{setSort(e.target.value as DashboardSort);setPage(0)}}>{(['name','state','cpu','memoryBytes'] as const).map(k=><option key={k} value={k}>{tr(k)}</option>)}</select>
      <select className={control} aria-label={tr('sort')+' / '+tr(direction==='asc'?'ascending':'descending')} value={direction} onChange={e=>{setDirection(e.target.value as 'asc'|'desc');setPage(0)}}><option value="asc">{tr('ascending')}</option><option value="desc">{tr('descending')}</option></select>
    </div>
    <div className="overflow-x-auto"><table className="w-full min-w-[420px] border-collapse text-left text-sm tabular-nums">
      <thead className="text-xs text-muted"><tr>{(['name','state','cpu','memoryBytes'] as const).map(k=><th key={k} scope="col" className="p-2" aria-sort={sort===k?(direction==='asc'?'ascending':'descending'):undefined}>{tr(k)}</th>)}</tr></thead>
      <tbody>{rows.slice(index*pageSize,(index+1)*pageSize).map(row=>row.kind==='group'?<tr key={'g:'+row.g.id} className="border-t border-hairline bg-canvas-soft" data-performance-game={row.g.id}>
        <th scope="row" className="max-w-60 p-2 font-medium"><button type="button" className="flex max-w-full items-center gap-1 text-left focus-visible:outline focus-visible:outline-2" aria-expanded={expanded.has(row.g.id)} onClick={()=>toggle(row.g.id)}>{expanded.has(row.g.id)?<ChevronDown className="size-4 shrink-0"/>:<ChevronRight className="size-4 shrink-0"/>}<span className="break-all">{row.g.name} ({row.g.accounts.length})</span></button>{row.g.archived?<span className="block text-xs text-muted">{tr('archived')}</span>:null}{row.g.crossTab.memoryBytes!==null?<span className="block text-xs text-muted">{tr('crossTab')}: {format(row.g.crossTab.cpu,'cpu')} / {format(row.g.crossTab.memoryBytes,'memoryBytes')}</span>:null}</th>
        <td className="p-2 text-xs text-muted">{tr(row.g.partial?'partial':'associated')}</td><td className="p-2">{format(row.g.cpu,'cpu')}</td><td className="p-2">{format(row.g.memoryBytes,'memoryBytes')}</td>
      </tr>:<tr key={'a:'+row.a.id} className="border-t border-hairline" data-performance-account={row.a.id}><th scope="row" className="max-w-60 break-all py-2 pl-7 pr-2 font-normal">{row.a.name}<span className="block text-xs text-muted">{row.g.name}{row.a.poppedOut?' · '+tr('poppedOut'):''}</span></th><td className="p-2 text-xs text-muted">{tr(row.a.state)}</td><td className="p-2">{format(row.a.cpu,'cpu')}</td><td className="p-2">{format(row.a.memoryBytes,'memoryBytes')}</td></tr>)}</tbody>
    </table></div>
    {rows.length===0?<p className="p-3 text-sm text-muted">{tr('none')}</p>:null}
    <Pager index={index} count={pages} onChange={setPage} tr={tr}/>
  </section>
}

function ProcessTable({model,tr,format}:{model:Model;tr:Translate;format:Format}){
  const [open,setOpen]=useState(false)
  const [page,setPage]=useState(0)
  const count=Math.max(1,Math.ceil(model.processes.length/pageSize)),index=Math.min(page,count-1)
  return <section className={card}>
    <h2 className="text-base font-semibold">{tr('processes')}</h2><p className="mt-1 text-xs text-muted">{tr('processCoverage')}: {model.coverage?tr('cpu')+' '+tr(model.coverage.cpuComplete?'measured':'partial')+' / '+tr('memoryBytes')+' '+tr(model.coverage.processComplete?'measured':'partial'):'N/A'}</p>
    <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[340px] text-left text-sm tabular-nums"><thead className="text-xs text-muted"><tr><th scope="col" className="p-2">{tr('type')}</th><th scope="col" className="p-2">{tr('cpu')}</th><th scope="col" className="p-2">{tr('memoryBytes')}</th></tr></thead><tbody>{bucketKeys.map(key=><tr key={key} className="border-t border-hairline"><th scope="row" className="p-2 font-normal">{tr(key)}</th><td className="p-2">{format(model.buckets[key].cpu,'cpu')}</td><td className="p-2">{format(model.buckets[key].memoryBytes,'memoryBytes')}</td></tr>)}</tbody></table></div>
    <Button className="mt-3" size="sm" variant="secondary" aria-expanded={open} onPress={()=>setOpen(v=>!v)}>{tr('details')}</Button>
    {open?<div className="mt-2"><p className="text-xs text-muted">{model.processes.length}/{model.detailCounts?.processes??0} {tr('processes')}</p>
      <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-left text-xs tabular-nums"><thead className="text-muted"><tr>{(['type','cpu','memoryBytes','privateBytes','accounts','tabs'] as const).map(k=><th key={k} scope="col" className="p-2">{tr(k)}</th>)}</tr></thead><tbody>{model.processes.slice(index*pageSize,(index+1)*pageSize).map(p=><tr key={p.key} className="border-t border-hairline"><th scope="row" className="p-2 font-normal">{p.type}<span className="block text-muted">{tr(p.bucket)} / {tr('cpu')}: {tr(p.cpu===null?'unavailable':'measured')}</span></th><td className="p-2">{format(p.cpu,'cpu')}</td><td className="p-2">{format(p.memoryBytes,'memoryBytes')}</td><td className="p-2">{format(p.privateBytes,'memoryBytes')}</td><td className="p-2">{p.accountCount}</td><td className="p-2">{p.tabCount}</td></tr>)}</tbody></table></div>
      <p className="mt-2 text-xs text-muted">{tr('privateNote')}</p><Pager index={index} count={count} onChange={setPage} tr={tr}/>
    </div>:null}
  </section>
}

export function PerformancePage(){
  const snapshot=useAppStore(s=>s.snapshot)
  const {state,payload,last}=useFreshMetrics()
  const [range,setRange]=useState<DashboardRange>(60)
  const locale=snapshot.locale
  const tr:Translate=key=>performanceText(locale,key)
  const format=useMemo<Format>(()=>{
    const n=new Intl.NumberFormat(locale==='pt'?'pt-BR':locale,{maximumFractionDigits:2})
    return (value,metric)=>value===null?'N/A':metric==='cpu'?n.format(value)+'%':value>=1024**3?n.format(value/1024**3)+' GiB':n.format(value/1024**2)+' MiB'
  },[locale])
  const model=useMemo(()=>projectDashboard(snapshot.tabs,snapshot.accounts,payload),[snapshot.tabs,snapshot.accounts,payload])
  const measurement=payload?.measurement
  const system=model.systemMemory
  const status=state==='live'?(measurement?.state==='measured'?'live':measurement?.state??'loading'):state
  const tiles=[{label:'appCpu',icon:Cpu,value:format(model.totals.cpu,'cpu'),note:''},{label:'appRam',icon:MemoryStick,value:format(model.totals.memoryBytes,'memoryBytes'),note:tr('ramNote')},{label:'gpu',icon:Monitor,value:format(model.gpu.cpu,'cpu')+' / '+format(model.gpu.memoryBytes,'memoryBytes'),note:tr(model.gpu.state)+': '+tr('gpuNote')},{label:system?.availableBytes!=null?'availableRam':'freeRam',icon:Server,value:format(system?.availableBytes??system?.freeBytes??null,'memoryBytes'),note:tr('total')+': '+format(system?.totalBytes??null,'memoryBytes')}] as const
  return <div className="h-full overflow-y-auto overflow-x-hidden p-4" data-testid="performance-page" data-performance-state={status}>
    <div className="mx-auto max-w-6xl space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2"><div><h1 className="flex items-center gap-2 text-xl font-semibold"><Activity className="size-5 text-signal"/>{tr('title')}</h1><p className="text-sm text-muted">{tr('subtitle')}</p></div><div className="text-right text-xs"><p className="font-medium" data-performance-sample={payload?.sequence??''}>{tr(status)}</p><p className="text-muted">{tr('lastSample')}: {last===null?'N/A':new Date(last).toLocaleTimeString(locale==='pt'?'pt-BR':locale)}</p></div></header>
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">{tiles.map(({label,icon:Icon,value,note})=><section key={label} className={card}><div className="flex items-start justify-between gap-2 text-xs text-muted"><span>{tr(label)}</span><Icon className="size-4 shrink-0" aria-hidden="true"/></div><p className="mt-2 break-words text-lg font-semibold tabular-nums" data-performance-overview={label}>{value}</p>{note?<p className="mt-1 text-xs text-muted">{note}</p>:null}</section>)}</div>
      <p className="text-xs text-muted">{model.running} {tr('running')} · {model.closed} {tr('closed')} · {tr('coverage')}: {model.coverage?model.coverage.attributedAccounts+'/'+model.coverage.runningAccounts:'N/A'}</p>
      {model.truncated?<p className="rounded-md border border-hairline p-2 text-xs text-muted">{tr('truncated')}</p>:null}
      <section><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">{tr('history')}</h2><div className="flex gap-1" role="group" aria-label={tr('range')}>{([30,60,120] as const).map(seconds=><Button key={seconds} size="sm" variant={range===seconds?'primary':'secondary'} aria-pressed={range===seconds} onPress={()=>setRange(seconds)}>{seconds}s</Button>)}</div></div><div className="grid grid-cols-2 gap-2"><HistoryChart payload={payload} range={range} metric="cpu" tr={tr} format={format}/><HistoryChart payload={payload} range={range} metric="memoryBytes" tr={tr} format={format}/></div></section>
      <GamesTable model={model} locale={locale} tr={tr} format={format}/>
      <ProcessTable model={model} tr={tr} format={format}/>
      <CachePanel snapshot={snapshot}/>
      <p className="text-xs text-muted">{tr('noHardware')}</p>
    </div>
  </div>
}
