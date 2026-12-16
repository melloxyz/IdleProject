import type { AggregateHistoryPoint, MetricState, MetricValues, MetricsPayload } from './metricsAccounting'
import type { Account, GameTab, Locale } from './types'

export type DashboardMetric = keyof MetricValues
export type DashboardRange = 30 | 60 | 120
export type DashboardRow = MetricValues & { id:string; name:string; state:MetricState }
export type DashboardAccount = DashboardRow & { poppedOut:boolean }
export type DashboardGroup = MetricValues & { id:string; name:string; archived:boolean; partial:boolean; crossTab:MetricValues; accounts:DashboardAccount[] }
export type DashboardSort = 'name' | 'state' | DashboardMetric
const missing:MetricValues = {cpu:null,memoryBytes:null}
const valid = (n:number|null|undefined):n is number => typeof n==='number' && Number.isFinite(n) && n>=0

export function historySummary(history:readonly AggregateHistoryPoint[], end:number, range:DashboardRange, metric:DashboardMetric) {
  const points=history.filter(p=>p.monotonicMs>=end-range*1000 && p.monotonicMs<=end)
  const segments:{time:number;value:number}[][]=[]
  let previous:AggregateHistoryPoint|undefined
  let segment:{time:number;value:number}[]=[]
  let current:number|null=null, sum=0, peak:number|null=null, validCount=0
  for(const p of points){
    const value=p[metric]
    const covered=metric==='cpu'?p.cpuComplete:p.processComplete
    if(p.gap || (previous && (p.sequence!==previous.sequence+1 || p.monotonicMs<=previous.monotonicMs || p.monotonicMs-previous.monotonicMs>2500))) segment=[]
    previous=p
    current=covered && valid(value)?value:null
    if(current===null){segment=[];continue}
    if(!segment.length)segments.push(segment)
    segment.push({time:p.monotonicMs,value:current})
    sum+=current;peak=peak===null?current:Math.max(peak,current);validCount++
  }
  return {segments,current,average:validCount?sum/validCount:null,peak,validCount,totalCount:points.length}
}

export function dashboardFreshness(receivedAt:number|null,now:number,visible:boolean) {
  if(!visible)return 'paused'
  if(receivedAt===null)return 'loading'
  return now<receivedAt || now-receivedAt>=3000?'stale':'live'
}

export function projectDashboard(tabs:readonly GameTab[],accounts:Record<string,Account>,payload:MetricsPayload|null){
  const m=payload?.measurement
  const totals={cpu:m?.coverage.cpuComplete && valid(payload?.aggregate.cpu)?payload.aggregate.cpu:null,memoryBytes:m?.coverage.processComplete && valid(payload?.aggregate.memoryBytes)?payload.aggregate.memoryBytes:null}
  // A partial GPU subtotal is not the CPU usage of all GPU processes.
  // A process can appear for one sample before its first valid CPU interval.
  const gpuState=m?.capabilities.gpuProcess??'unavailable'
  const gpu:MetricValues & {state:'measured'|'partial'|'unavailable'}={
    cpu:gpuState==='measured'&&m?.coverage.processComplete&&valid(payload?.aggregate.gpuCpu)?payload.aggregate.gpuCpu:null,
    memoryBytes:gpuState!=='unavailable'&&m?.coverage.processComplete&&valid(payload?.aggregate.gpuMemoryBytes)?payload.aggregate.gpuMemoryBytes:null,
    state:gpuState==='unavailable'?'unavailable':!m?.coverage.processComplete?'partial':gpuState
  }
  const byTab=new Map<string,DashboardAccount[]>()
  let running=0,closed=0
  for(const a of Object.values(accounts)){
    if(a.status==='running')running++;else closed++
    const row=payload && Object.hasOwn(payload.perAccount,a.id)?payload.perAccount[a.id]:undefined
    const state=a.status==='closed'?'closed':row && row.state!=='closed'?row.state:'unavailable'
    const exclusive=state==='measured'||state==='warmup'
    const projected:DashboardAccount={id:a.id,name:a.name,state,poppedOut:a.poppedOut,cpu:state==='measured'&&valid(row?.cpu)?row.cpu:null,memoryBytes:exclusive&&valid(row?.memoryBytes)?row.memoryBytes:null}
    const list=byTab.get(a.tabId)??[]
    list.push(projected);byTab.set(a.tabId,list)
  }
  const measuredTabs=new Map(m?.tabs.map(t=>[t.tabId,t]))
  const groups:DashboardGroup[]=tabs.map(tab=>{
    const measured=measuredTabs.get(tab.id)
    const rows=byTab.get(tab.id)??[]
    const count=rows.filter(a=>a.state!=='closed').length
    return {id:tab.id,name:tab.name,archived:tab.archived,accounts:rows,cpu:measured?.associated.cpu??null,memoryBytes:measured?.associated.memoryBytes??null,crossTab:measured?.crossTab??missing,partial:!m||!m.coverage.processComplete||!m.coverage.cpuComplete||!measured||measured.runningAccounts!==count||measured.attributedAccounts!==count}
  })
  return {totals,gpu,groups,running,closed,buckets:m?{...m.buckets,gpu:{cpu:gpu.cpu,memoryBytes:gpu.memoryBytes}}:{main:missing,shell:missing,utility:missing,gpu:missing,account:missing,shared:missing,unattributed:missing},systemMemory:m?.systemMemory??null,coverage:m?.coverage??null,truncated:m?.truncated??false,processes:m?.processes??[],detailCounts:m?.detailCounts??null}
}

export function compareDashboardRows(sort:DashboardSort,direction:'asc'|'desc',locale:Locale){
  const collator=new Intl.Collator(locale==='pt'?'pt-BR':locale,{numeric:true,sensitivity:'base'})
  const sign=direction==='asc'?1:-1
  return (a:DashboardRow,b:DashboardRow)=>{
    if(sort==='cpu'||sort==='memoryBytes'){
      const av=a[sort],bv=b[sort]
      if(av===null && bv!==null)return 1
      if(av!==null && bv===null)return -1
      if(av!==null && bv!==null && av!==bv)return sign*(av-bv)
    }else{
      const result=collator.compare(a[sort],b[sort])
      if(result)return sign*result
    }
    return a.id<b.id?-1:a.id>b.id?1:0
  }
}
