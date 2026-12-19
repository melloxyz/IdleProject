/** Main-owned measurement contract. No command lines, URLs, process names or game data. */
export const MAX_METRIC_DETAILS = 256
export const MAX_METRIC_PAYLOAD_BYTES = 128 * 1024
export const MAX_METRIC_HISTORY = 120
export const MAX_METRIC_AGE_MS = 120_000
const MAX_SAMPLE_GAP_MS = 2500

export type MetricValues = { cpu: number | null; memoryBytes: number | null }
export type MetricState = 'measured' | 'shared' | 'warmup' | 'stale' | 'unavailable' | 'closed'
export type AccountMetrics = MetricValues & {
  state: MetricState
  processKey: string | null
  lastActivityAt: number | null
}
export type AggregateMetrics = MetricValues & {
  gpuCpu: number | null
  gpuMemoryBytes: number | null
  fps: null
  uptimeMs: number
}
const processTypes = ['Browser','Tab','Utility','Zygote','Sandbox helper','GPU','Pepper Plugin','Pepper Plugin Broker','Unknown'] as const
type ProcessType = typeof processTypes[number]
const buckets = ['main','shell','utility','gpu','account','shared','unattributed'] as const
type Bucket = typeof buckets[number]

export type RawProcessMetric = {
  pid: unknown
  creationTime: unknown
  type: unknown
  cpu?: { percentCPUUsage?: unknown } | null
  memory?: { workingSetSize?: unknown; privateBytes?: unknown } | null
}
type ProcessIdentity = { pid:number; creationTime:number; key:string; type:ProcessType }
type NormalizedProcess = ProcessIdentity & { rawCpu:number; memoryBytes:number; privateBytes:number|null }
export type ProcessMeasurement = ProcessIdentity & MetricValues & {
  privateBytes:number|null
  bucket:Bucket
  accountCount:number
  tabCount:number
  shell:boolean
  uncertainAccountCount:number
  otherRendererCount:number
}
export type ViewRef = {pid:number; generation:number}
export type ViewObservation = ViewRef & { accountId:string; lastActivityAt:number|null }
type AccountInput = {id:string; tabId:string; status:'running'|'closed'; lastActivityAt:number|null}
export type MetricInput = {
  rows:readonly RawProcessMetric[]
  accounts:readonly AccountInput[]
  before:readonly ViewObservation[]
  after:readonly ViewObservation[]
  shellBefore:ViewRef|null
  shellAfter:ViewRef|null
  otherBefore?:readonly ViewRef[]|null
  otherAfter?:readonly ViewRef[]|null
  mainPid:number
  at:number
  monotonicMs:number
  uptimeMs:number
  systemMemory:unknown
}
export type SystemMemory = {totalBytes:number; freeBytes:number; availableBytes:number|null}
type TabMeasurement = {
  tabId:string
  associated:MetricValues
  crossTab:MetricValues
  processCount:number
  crossTabProcessCount:number
  runningAccounts:number
  attributedAccounts:number
}
type Coverage = {
  complete:boolean
  processComplete:boolean
  cpuComplete:boolean
  accountComplete:boolean
  validProcesses:number
  rejectedRows:number
  duplicateRows:number
  runningAccounts:number
  attributedAccounts:number
}
export type AggregateHistoryPoint = MetricValues & {
  sequence:number; at:number; monotonicMs:number; gap:boolean
  cpuComplete:boolean; processComplete:boolean
  gpuCpu:number|null; gpuMemoryBytes:number|null
}
export type Measurement = {
  gap:boolean
  state:'measured'|'warmup'|'incomplete'|'unavailable'
  units:{cpu:'electron-percent-since-last-call'; ram:'working-set-bytes'; privateMemory:'private-bytes'}
  capabilities:{systemMemory:'measured'|'unavailable';systemCpu:'unavailable';hardwareGpu:'unavailable';privateMemory:'measured'|'partial'|'unavailable';gpuProcess:'measured'|'partial'|'unavailable'}
  systemMemory:SystemMemory|null
  coverage:Coverage
  buckets:Record<Bucket,MetricValues>
  processes:ProcessMeasurement[]
  tabs:TabMeasurement[]
  truncated:boolean
  detailCounts:{processes:number; accounts:number; tabs:number}
}
export type MetricsPayload = {
  at:number
  monotonicMs:number
  sequence:number
  perAccount:Record<string,AccountMetrics>
  aggregate:AggregateMetrics
  measurement:Measurement
  history:AggregateHistoryPoint[]
}

const nonnegative = (value:unknown):value is number => typeof value==='number' && Number.isFinite(value) && value>=0 && value<=Number.MAX_SAFE_INTEGER
const positiveId = (value:unknown):value is number => typeof value==='number' && Number.isSafeInteger(value) && value>0
const asBytes = (value:unknown):number|null => nonnegative(value) && Number.isSafeInteger(value*1024) ? value*1024 : null
const safeId = (id:unknown):id is string => typeof id==='string' && id.length>0 && id.length<=128 && !Array.from(id).some(character=>character.charCodeAt(0)<32 || character.charCodeAt(0)===127)
const activity = (at:unknown):number|null => nonnegative(at) ? at : null
const equalRef = (a:ViewRef|undefined|null,b:ViewRef|undefined|null):boolean =>
  !!a && !!b && positiveId(a.pid) && positiveId(a.generation) && a.pid===b.pid && a.generation===b.generation

export function normalizeSystemMemory(value:unknown):SystemMemory|null {
  if(!value || typeof value!=='object')return null
  const raw=value as Record<string,unknown>
  const totalBytes=asBytes(raw.total), freeBytes=asBytes(raw.free)
  if(totalBytes===null || totalBytes===0 || freeBytes===null || freeBytes>totalBytes)return null
  const available=asBytes(raw.available)
  return {totalBytes,freeBytes,availableBytes:available!==null && available<=totalBytes ? available : null}
}

function normalizeRows(rows:readonly RawProcessMetric[]) {
  const byPid=new Map<number,NormalizedProcess>()
  const blocked=new Set<number>()
  let rejectedRows=0, duplicateRows=0
  for(const row of rows){
    const pid=row?.pid
    const creationTime=row?.creationTime
    const cpu=row?.cpu?.percentCPUUsage
    const memoryBytes=asBytes(row?.memory?.workingSetSize)
    const type=row?.type
    if(!positiveId(pid) || !nonnegative(creationTime) || creationTime===0 ||
       !nonnegative(cpu) || memoryBytes===null || typeof type!=='string' || !processTypes.includes(type as ProcessType)){
      rejectedRows++
      if(positiveId(pid)){blocked.add(pid); if(byPid.delete(pid))rejectedRows++}
      continue
    }
    if(blocked.has(pid)){rejectedRows++; continue}
    const next:NormalizedProcess={pid,creationTime,key:pid+':'+creationTime,type:type as ProcessType,rawCpu:cpu,memoryBytes,privateBytes:asBytes(row.memory?.privateBytes)}
    const previous=byPid.get(pid)
    if(previous){
      duplicateRows++
      if(previous.key!==next.key || previous.type!==next.type || previous.rawCpu!==next.rawCpu ||
         previous.memoryBytes!==next.memoryBytes || previous.privateBytes!==next.privateBytes){
        byPid.delete(pid); blocked.add(pid); rejectedRows+=2
      }
      continue
    }
    byPid.set(pid,next)
  }
  return {byPid,rejectedRows,duplicateRows}
}

function observations(items:readonly ViewObservation[]) {
  const byId=new Map<string,ViewObservation>()
  const ambiguous=new Set<string>()
  for(const item of items){
    if(!safeId(item.accountId))continue
    if(byId.has(item.accountId)){ambiguous.add(item.accountId);continue}
    byId.set(item.accountId,item)
  }
  return {byId,ambiguous}
}

function sum(items:readonly MetricValues[]):MetricValues {
  let cpu=0, memoryBytes=0, cpuCount=0, ramCount=0
  for(const item of items){
    if(item.cpu!==null){cpu+=item.cpu;cpuCount++}
    if(item.memoryBytes!==null){memoryBytes+=item.memoryBytes;ramCount++}
  }
  return {
    cpu:cpuCount && nonnegative(cpu) ? cpu : null,
    memoryBytes:ramCount && Number.isSafeInteger(memoryBytes) ? memoryBytes : null
  }
}

export function metricPayloadBytes(payload:MetricsPayload):number {
  return new TextEncoder().encode(JSON.stringify(payload)).byteLength
}

/** Bound detail rows, never change totals or hide truncation. */
function boundPayload(payload:MetricsPayload):MetricsPayload {
  const m=payload.measurement
  let accounts=Object.entries(payload.perAccount).slice(0,MAX_METRIC_DETAILS)
  m.processes=m.processes.slice(0,MAX_METRIC_DETAILS)
  m.tabs=m.tabs.slice(0,MAX_METRIC_DETAILS)
  payload.perAccount=Object.fromEntries(accounts)
  const counts=m.detailCounts
  m.truncated=counts.accounts>accounts.length || counts.processes>m.processes.length || counts.tabs>m.tabs.length
  while(metricPayloadBytes(payload)>MAX_METRIC_PAYLOAD_BYTES){
    m.truncated=true
    const largest=Math.max(accounts.length,m.processes.length,m.tabs.length)
    if(largest===0)throw Error('Metric aggregate payload exceeds bound')
    if(largest===accounts.length){
      accounts=accounts.slice(0,Math.floor(accounts.length/2))
      payload.perAccount=Object.fromEntries(accounts)
    }else if(largest===m.processes.length)m.processes=m.processes.slice(0,Math.floor(m.processes.length/2))
    else m.tabs=m.tabs.slice(0,Math.floor(m.tabs.length/2))
  }
  return payload
}

/** Single stream state. The caller invokes pause without calling the OS APIs. */
export class MetricsAccumulator {
  private previousKeys=new Set<string>()
  private previousAssignments=new Map<string,{generation:number;pid:number;key:string}>()
  private lastMonotonic:number|null=null
  private sequence=0
  private paused=false
  private history:AggregateHistoryPoint[]=[]

  pause():void { this.paused=true; this.previousKeys.clear() }

  reset():void {
    this.previousKeys.clear()
    this.previousAssignments.clear()
    this.lastMonotonic=null
    this.sequence=0
    this.paused=false
    this.history=[]
  }

  sample(input:MetricInput):MetricsPayload {
    if(!nonnegative(input.at) || !nonnegative(input.monotonicMs) || !nonnegative(input.uptimeMs) ||
       (this.lastMonotonic!==null && input.monotonicMs<=this.lastMonotonic))throw Error('Invalid metric clock')
    const gap=this.lastMonotonic!==null && (this.paused || input.monotonicMs-this.lastMonotonic>MAX_SAMPLE_GAP_MS)
    const warmup=this.lastMonotonic===null || gap || this.paused
    const normalized=normalizeRows(input.rows)
    const before=observations(input.before), after=observations(input.after)
    const shellStable=equalRef(input.shellBefore,input.shellAfter)
    const shellPids=new Set([input.shellBefore?.pid,input.shellAfter?.pid].filter(positiveId))
    const shellUncertain=shellPids.size>0 && !shellStable
    const otherUnknown=input.otherBefore===null || input.otherAfter===null
    const otherOwners=new Map<number,Set<number>>()
    for(const ref of [...(input.otherBefore??[]),...(input.otherAfter??[])]){
      if(!positiveId(ref.pid) || !positiveId(ref.generation))continue
      const owners=otherOwners.get(ref.pid)??new Set<number>()
      owners.add(ref.generation);otherOwners.set(ref.pid,owners)
    }
    const projections=new Map<string,AccountMetrics>()
    const associations=new Map<number,{accounts:string[];tabs:Set<string>}>()
    const tabStats=new Map<string,{running:number;attributed:number}>()
    const assignments=new Map<string,{generation:number;pid:number;key:string}>()
    const accountIds=new Set<string>()
    const runningIds=new Set(input.accounts.filter(a=>a.status==='running').map(a=>a.id))
    const possibleOwners=new Map<number,Set<string>>()
    for(const view of [...input.before,...input.after]){
      if(!runningIds.has(view.accountId) || !positiveId(view.pid))continue
      const owners=possibleOwners.get(view.pid)??new Set<string>()
      owners.add(view.accountId);possibleOwners.set(view.pid,owners)
    }
    let runningAccounts=0, attributedAccounts=0, invalidAccounts=0
    for(const account of input.accounts){
      if(!safeId(account.id) || !safeId(account.tabId) || accountIds.has(account.id)){
        invalidAccounts++;continue
      }
      accountIds.add(account.id)
      const stats=tabStats.get(account.tabId)??{running:0,attributed:0}
      tabStats.set(account.tabId,stats)
      const prior=before.byId.get(account.id), current=after.byId.get(account.id)
      const lastActivityAt=activity(current?.lastActivityAt??account.lastActivityAt)
      const projection:AccountMetrics={state:account.status==='closed'?'closed':'unavailable',cpu:null,memoryBytes:null,processKey:null,lastActivityAt}
      projections.set(account.id,projection)
      if(account.status==='closed')continue
      runningAccounts++;stats.running++
      if(before.ambiguous.has(account.id) || after.ambiguous.has(account.id) || ((prior || current) && !equalRef(prior,current))){
        projection.state='stale';continue
      }
      if(!current)continue
      const process=normalized.byPid.get(current.pid)
      if(!process || process.type!=='Tab' || process.pid===input.mainPid)continue
      const old=this.previousAssignments.get(account.id)
      assignments.set(account.id,{generation:current.generation,pid:current.pid,key:process.key})
      if(old && old.generation===current.generation && old.pid===current.pid && old.key!==process.key){
        projection.state='stale';continue
      }
      if(otherUnknown || (shellUncertain && shellPids.has(current.pid))){projection.state='stale';continue}
      const group=associations.get(current.pid)??{accounts:[],tabs:new Set<string>()}
      group.accounts.push(account.id);group.tabs.add(account.tabId);associations.set(current.pid,group)
      projection.processKey=process.key
      projection.state=warmup || !this.previousKeys.has(process.key) || !old || old.generation!==current.generation || old.pid!==current.pid ? 'warmup' : 'measured'
      attributedAccounts++;stats.attributed++
    }

    const processes:ProcessMeasurement[]=[]
    const bucketRows=Object.fromEntries(buckets.map(bucket=>[bucket,[] as ProcessMeasurement[]])) as Record<Bucket,ProcessMeasurement[]>
    const tabRows=new Map<string,{associated:ProcessMeasurement[];crossTab:ProcessMeasurement[]}>()
    for(const row of normalized.byPid.values()){
      const group=associations.get(row.pid)
      const accountCount=group?.accounts.length??0, tabCount=group?.tabs.size??0
      const shell=shellStable && shellPids.has(row.pid)
      const uncertainAccountCount=Math.max(0,(possibleOwners.get(row.pid)?.size??0)-accountCount)
      const otherRendererCount=otherOwners.get(row.pid)?.size??0
      const shared=accountCount>1 || (accountCount>0 && (shell || uncertainAccountCount>0 || otherRendererCount>0))
      const bucket:Bucket=row.pid===input.mainPid || row.type==='Browser'?'main':
        row.type==='GPU'?'gpu':row.type==='Utility'?'utility':shared?'shared':shell?'shell':accountCount===1?'account':'unattributed'
      const cpu=warmup || !this.previousKeys.has(row.key) ? null : row.rawCpu
      const measured:ProcessMeasurement={pid:row.pid,creationTime:row.creationTime,key:row.key,type:row.type,cpu,memoryBytes:row.memoryBytes,privateBytes:row.privateBytes,bucket,accountCount,tabCount,shell,uncertainAccountCount,otherRendererCount}
      processes.push(measured);bucketRows[bucket].push(measured)
      for(const id of group?.accounts??[]){
        const projection=projections.get(id)!
        if(uncertainAccountCount>0)projection.state='stale'
        else if(shared)projection.state='shared'
        else {
          projection.cpu=projection.state==='warmup'?null:cpu
          projection.memoryBytes=row.memoryBytes
        }
      }
      for(const tabId of group?.tabs??[]){
        const tab=tabRows.get(tabId)??{associated:[],crossTab:[]}
        tab.associated.push(measured)
        if(tabCount>1)tab.crossTab.push(measured)
        tabRows.set(tabId,tab)
      }
    }
    const totals=sum(processes)
    const gpu=sum(bucketRows.gpu)
    const processComplete=normalized.rejectedRows===0 && normalized.duplicateRows===0 && processes.length>0 && totals.memoryBytes!==null
    const cpuComplete=processComplete && processes.every(row=>row.cpu!==null) && totals.cpu!==null
    // Diagnostic copy only: classify rejected rows and new process samples; no PID, account ID, names, URL or raw process values emitted.
    if (!cpuComplete || !processComplete) {
      const allowed=(value:unknown)=>typeof value==='string' && processTypes.includes(value as ProcessType)?value:'invalid'
      console.error('UP3_DIAG_METRICS '+JSON.stringify({
        sequence:this.sequence+1,monotonicDeltaMs:this.lastMonotonic===null?null:input.monotonicMs-this.lastMonotonic,
        gap,warmup,processComplete,cpuComplete,rejectedRows:normalized.rejectedRows,duplicateRows:normalized.duplicateRows,
        rows:input.rows.map(row=>({type:allowed(row?.type),idValid:positiveId(row?.pid),creationValid:nonnegative(row?.creationTime)&&row?.creationTime!==0,cpuValid:nonnegative(row?.cpu?.percentCPUUsage),workingSetValid:asBytes(row?.memory?.workingSetSize)!==null})),
        processes:processes.map(row=>({type:row.type,bucket:row.bucket,newIdentity:!this.previousKeys.has(row.key),cpuMissing:row.cpu===null,ramMissing:row.memoryBytes===null}))
      }))
    }
    const accountComplete=invalidAccounts===0 && runningAccounts===attributedAccounts && !shellUncertain && !otherUnknown
    const coverage:Coverage={
      complete:processComplete && cpuComplete && accountComplete,processComplete,cpuComplete,accountComplete,
      validProcesses:processes.length,rejectedRows:normalized.rejectedRows,duplicateRows:normalized.duplicateRows,runningAccounts,attributedAccounts
    }
    const aggregate:AggregateMetrics={...totals,gpuCpu:gpu.cpu,gpuMemoryBytes:gpu.memoryBytes,fps:null,uptimeMs:input.uptimeMs}
    const tabs:TabMeasurement[]=[...tabStats].map(([tabId,stats])=>{
      const rows=tabRows.get(tabId)??{associated:[],crossTab:[]}
      return {tabId,associated:sum(rows.associated),crossTab:sum(rows.crossTab),processCount:rows.associated.length,crossTabProcessCount:rows.crossTab.length,runningAccounts:stats.running,attributedAccounts:stats.attributed}
    })
    const systemMemory=normalizeSystemMemory(input.systemMemory)
    const privateCount=processes.filter(row=>row.privateBytes!==null).length
    const sequence=this.sequence+1
    const point:AggregateHistoryPoint={...totals,sequence,at:input.at,monotonicMs:input.monotonicMs,gap,cpuComplete,processComplete,gpuCpu:gpu.cpu,gpuMemoryBytes:gpu.memoryBytes}
    const history=[...this.history.filter(item=>input.monotonicMs-item.monotonicMs<=MAX_METRIC_AGE_MS),point].slice(-MAX_METRIC_HISTORY)
    const payload=boundPayload({
      at:input.at,monotonicMs:input.monotonicMs,sequence,aggregate,perAccount:Object.fromEntries(projections),
      measurement:{
        gap,state:processes.length===0?'unavailable':warmup?'warmup':coverage.complete?'measured':'incomplete',
        units:{cpu:'electron-percent-since-last-call',ram:'working-set-bytes',privateMemory:'private-bytes'},
        capabilities:{
          systemMemory:systemMemory?'measured':'unavailable',systemCpu:'unavailable',hardwareGpu:'unavailable',
          privateMemory:privateCount===0?'unavailable':privateCount===processes.length?'measured':'partial',
          gpuProcess:bucketRows.gpu.length===0?'unavailable':bucketRows.gpu.every(row=>row.cpu!==null)?'measured':'partial'
        },systemMemory,coverage,
        buckets:Object.fromEntries(buckets.map(bucket=>[bucket,sum(bucketRows[bucket])])) as Record<Bucket,MetricValues>,
        processes,tabs,truncated:false,detailCounts:{processes:processes.length,accounts:projections.size,tabs:tabs.length}
      },history
    })
    this.sequence=sequence
    this.lastMonotonic=input.monotonicMs
    this.paused=false
    this.previousKeys=new Set(processes.map(row=>row.key))
    this.previousAssignments=assignments
    this.history=history
    return payload
  }
}
