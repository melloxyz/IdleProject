import { describe, expect, it } from 'vitest'
import { MetricsAccumulator, MAX_METRIC_DETAILS, MAX_METRIC_PAYLOAD_BYTES, metricPayloadBytes, normalizeSystemMemory } from './metricsAccounting'
import type { MetricInput, RawProcessMetric, ViewObservation } from './metricsAccounting'

const processRow = (pid:number, creationTime=100, type='Tab', cpu=0, workingSetSize=10):RawProcessMetric =>
  ({pid,creationTime,type,cpu:{percentCPUUsage:cpu},memory:{workingSetSize}})
const observation = (accountId:string,pid:number,generation=1):ViewObservation => ({accountId,pid,generation,lastActivityAt:null})
const account = (id:string,tabId='t',status:'running'|'closed'='running') => ({id,tabId,status,lastActivityAt:null})
const input = (monotonicMs:number, overrides:Partial<MetricInput>={}):MetricInput => ({
  rows:[processRow(1,100,'Browser',1,100),processRow(2,100,'GPU',0,20),processRow(3,100,'Tab',2,40)],
  accounts:[account('a')], before:[observation('a',3)],after:[observation('a',3)],
  shellBefore:null,shellAfter:null,mainPid:1,at:1_000_000+monotonicMs,monotonicMs,uptimeMs:monotonicMs,
  systemMemory:{total:1000,free:400,available:600},...overrides
})
function stable(overrides:Partial<MetricInput>={}){
  const service=new MetricsAccumulator()
  service.sample(input(1000,overrides))
  return service.sample(input(2000,overrides))
}

describe('PF1 accounting',()=>{
  it('counts a process once and exposes exclusive measured zero separately from missing',()=>{
    const result=stable({rows:[processRow(1,100,'Browser',0,0),processRow(3,100,'Tab',0,0)],accounts:[account('a'),account('b'),account('c','t','closed')]})
    expect(result.aggregate.cpu).toBe(0)
    expect(result.aggregate.memoryBytes).toBe(0)
    expect(result.perAccount.a).toMatchObject({state:'measured',cpu:0,memoryBytes:0})
    expect(result.perAccount.b).toMatchObject({state:'unavailable',cpu:null,memoryBytes:null})
    expect(result.perAccount.c).toMatchObject({state:'closed',cpu:null,memoryBytes:null})
  })
  it('does not allocate a shared PID to either account and unions within and across tabs',()=>{
    const result=stable({accounts:[account('a'),account('b'),account('c','u')],before:[observation('a',3),observation('b',3,2),observation('c',3,3)],after:[observation('a',3),observation('b',3,2),observation('c',3,3)]})
    expect(result.aggregate.memoryBytes).toBe(160*1024)
    expect(result.perAccount.a).toMatchObject({state:'shared',cpu:null,memoryBytes:null})
    expect(result.perAccount.b.state).toBe('shared')
    expect(result.perAccount.c.state).toBe('shared')
    expect(result.measurement.processes.find(p=>p.pid===3)).toMatchObject({bucket:'shared',accountCount:3,tabCount:2})
    expect(result.measurement.tabs).toEqual(expect.arrayContaining([
      expect.objectContaining({tabId:'t',associated:{cpu:2,memoryBytes:40960},crossTab:{cpu:2,memoryBytes:40960}}),
      expect.objectContaining({tabId:'u',associated:{cpu:2,memoryBytes:40960},crossTab:{cpu:2,memoryBytes:40960}})
    ]))
    expect(result.measurement.buckets.shared.memoryBytes).toBe(40960)
  })
  it('never treats a shell-sharing renderer as exclusive account resources',()=>{
    const shell={pid:3,generation:99}
    const result=stable({shellBefore:shell,shellAfter:shell})
    expect(result.perAccount.a.state).toBe('shared')
    expect(result.measurement.processes.find(p=>p.pid===3)).toMatchObject({bucket:'shared',shell:true})
  })
  it('rejects conflicting PID identities and invalid data, counts an exact duplicate once',()=>{
    const rows=[processRow(1,100,'Browser',1,100),processRow(1,100,'Browser',1,100),processRow(3),processRow(3,101),processRow(4,100,'Tab',NaN,10),processRow(5,100,'Tab',0,-1)]
    const result=stable({rows})
    expect(result.aggregate.memoryBytes).toBe(102400)
    expect(result.aggregate.cpu).toBe(1)
    expect(result.measurement.coverage).toMatchObject({complete:false,validProcesses:1})
    expect(result.perAccount.a.state).toBe('unavailable')
  })
  it('marks a changed or destroyed view stale and does not leak the previous account projection',()=>{
    const service=new MetricsAccumulator()
    service.sample(input(1000))
    const changed=service.sample(input(2000,{after:[observation('a',3,2)]}))
    expect(changed.perAccount.a).toMatchObject({state:'stale',cpu:null,memoryBytes:null})
    const deleted=service.sample(input(3000,{accounts:[],before:[],after:[]}))
    expect(deleted.perAccount).toEqual({})
    expect(deleted.measurement.processes.find(p=>p.pid===3)?.bucket).toBe('unattributed')
  })
  it('does not claim exclusive resources when another app-owned renderer shares a PID',()=>{
    const result=stable({otherBefore:[{pid:3,generation:99}],otherAfter:[{pid:3,generation:99}]})
    expect(result.perAccount.a).toMatchObject({state:'shared',cpu:null,memoryBytes:null})
    expect(result.measurement.processes.find(p=>p.pid===3)).toMatchObject({bucket:'shared',otherRendererCount:1})
    const unknown=stable({otherBefore:null,otherAfter:null})
    expect(unknown.perAccount.a).toMatchObject({state:'stale',cpu:null,memoryBytes:null})
    expect(unknown.measurement.coverage.accountComplete).toBe(false)
  })
  it('does not claim exclusive resources when a second view might share the process',()=>{
    const result=stable({accounts:[account('a'),account('b')],before:[observation('a',3),observation('b',3,2)],after:[observation('a',3)]})
    expect(result.perAccount.a).toMatchObject({state:'stale',cpu:null,memoryBytes:null})
    expect(result.measurement.processes.find(p=>p.pid===3)).toMatchObject({bucket:'shared',uncertainAccountCount:1})
  })
  it('distinguishes PID reuse, view restart and first valid zero',()=>{
    const service=new MetricsAccumulator()
    const initial=service.sample(input(1000))
    expect(initial.aggregate.cpu).toBeNull()
    expect(initial.perAccount.a.state).toBe('warmup')
    const reused=[processRow(1,100,'Browser',1,100),processRow(3,101,'Tab',0,40)]
    expect(service.sample(input(2000,{rows:reused})).perAccount.a.state).toBe('stale')
    const valid=service.sample(input(3000,{rows:reused}))
    expect(valid.perAccount.a).toMatchObject({state:'measured',cpu:0,memoryBytes:40960})
    const restarted=service.sample(input(4000,{rows:reused,before:[observation('a',3,2)],after:[observation('a',3,2)]}))
    expect(restarted.perAccount.a).toMatchObject({state:'warmup',cpu:null})
  })
  it('preserves gaps, caps aggregate-only history, and does not sample on pause',()=>{
    const service=new MetricsAccumulator()
    for(let i=1;i<=140;i++)service.sample(input(i*1000))
    service.pause()
    const resumed=service.sample(input(150000))
    expect(resumed.aggregate.cpu).toBeNull()
    expect(resumed.measurement.gap).toBe(true)
    expect(resumed.history.length).toBeLessThanOrEqual(120)
    expect(resumed.history.every(row=>resumed.monotonicMs-row.monotonicMs<=120000)).toBe(true)
    expect(resumed.history.at(-1)).toMatchObject({sequence:141,gap:true,cpu:null})
    expect(resumed.history.every(row=>!('perAccount' in row))).toBe(true)
    service.reset()
    expect(service.sample(input(151000)).history).toHaveLength(1)
  })
  it('computes totals before caps and stays below the bounded payload budget',()=>{
    const accounts=Array.from({length:600},(_,i)=>account('a'+i+'x'.repeat(100),'t'+i+'x'.repeat(100)))
    const views=accounts.map((a,i)=>observation(a.id,i+100))
    const rows=views.map(v=>processRow(v.pid))
    const result=stable({accounts,before:views,after:views,rows})
    expect(result.aggregate.memoryBytes).toBe(600*10240)
    expect(result.measurement.coverage.validProcesses).toBe(600)
    expect(result.measurement.truncated).toBe(true)
    expect(result.measurement.processes.length).toBeLessThanOrEqual(MAX_METRIC_DETAILS)
    expect(Object.keys(result.perAccount).length).toBeLessThanOrEqual(MAX_METRIC_DETAILS)
    expect(metricPayloadBytes(result)).toBeLessThanOrEqual(MAX_METRIC_PAYLOAD_BYTES)
  })
  it('validates system memory without presenting unsupported hardware GPU or system CPU',()=>{
    expect(normalizeSystemMemory({total:1000,free:200,available:400})).toEqual({totalBytes:1024000,freeBytes:204800,availableBytes:409600})
    expect(normalizeSystemMemory({total:1000,free:200,available:undefined})?.availableBytes).toBeNull()
    expect(normalizeSystemMemory({total:1000,free:1001})).toBeNull()
    expect(stable().measurement.capabilities).toMatchObject({hardwareGpu:'unavailable',systemCpu:'unavailable'})
  })
})
