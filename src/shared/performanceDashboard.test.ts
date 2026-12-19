import { describe, expect, it } from 'vitest'
import { MetricsAccumulator, type AggregateHistoryPoint, type MetricInput } from './metricsAccounting'
import { historySummary, projectDashboard, compareDashboardRows, dashboardFreshness, type DashboardRow } from './performanceDashboard'
import { LOCALES, type Account, type GameTab } from './types'
import { performanceText, performanceKeys } from './performanceText'

const point = (sequence:number, monotonicMs:number, cpu:number|null, memoryBytes:number|null, gap=false, cpuComplete=true, processComplete=true):AggregateHistoryPoint =>
  ({sequence,at:monotonicMs,monotonicMs,cpu,memoryBytes,gap,cpuComplete,processComplete,gpuCpu:null,gpuMemoryBytes:null})
const tab=(id:string,archived=false):GameTab=>({id,name:'Same name',archived,baseUrl:'https://example.invalid',layout:'grid',accountOrder:[],activeAccountId:null})
const account=(id:string,tabId:string,status:Account['status']='running'):Account=>({id,tabId,name:'Same name',status,color:'#fff',url:'https://example.invalid',homeUrl:'https://example.invalid',muted:false,zoomFactor:1,lastActivityAt:null,poppedOut:false,freeBounds:null})
const a=account('a','t'), b=account('b','u'), c=account('c','t','closed'), missing=account('d','t')
function sample(){
  const service=new MetricsAccumulator()
  const observations=[{accountId:'a',pid:2,generation:1,lastActivityAt:null},{accountId:'b',pid:2,generation:2,lastActivityAt:null}]
  const input:MetricInput={rows:[{pid:1,creationTime:100,type:'Browser',cpu:{percentCPUUsage:0},memory:{workingSetSize:100}},{pid:2,creationTime:100,type:'Tab',cpu:{percentCPUUsage:2},memory:{workingSetSize:40}}],accounts:[a,b,c],before:observations,after:observations,shellBefore:null,shellAfter:null,mainPid:1,at:1000,monotonicMs:1000,uptimeMs:1000,systemMemory:{total:1000,free:400}}
  service.sample(input)
  return service.sample({...input,at:2000,monotonicMs:2000,uptimeMs:2000})
}
describe('Performance dashboard projection',()=>{
  it('keeps zeros, gaps and per-metric coverage distinct in the selected monotonic window',()=>{
    const points=[point(1,1000,9,9),point(2,32000,0,10),point(3,33000,3,20,false,false),point(4,34000,4,30,true,true,false),point(5,35000,6,40)]
    const cpu=historySummary(points,35000,30,'cpu')
    expect(cpu).toMatchObject({current:6,average:10/3,peak:6,validCount:3,totalCount:4})
    expect(cpu.segments.map(s=>s.map(p=>p.value))).toEqual([[0],[4,6]])
    const ram=historySummary(points,35000,30,'memoryBytes')
    expect(ram).toMatchObject({current:40,average:70/3,peak:40,validCount:3,totalCount:4})
    expect(ram.segments.map(s=>s.map(p=>p.value))).toEqual([[10,20],[40]])
  })
  it('does not bridge a gap, missing sample, sequence break or invalid numeric value',()=>{
    const points=[point(1,1000,0,0),point(2,2000,null,1),point(3,3000,2,2),point(5,4000,3,3),point(6,5000,NaN,4),point(7,6000,4,5,true)]
    expect(historySummary(points,6000,30,'cpu').segments.map(s=>s.map(p=>p.value))).toEqual([[0],[2],[3],[4]])
    expect(historySummary(points,6000,30,'cpu').validCount).toBe(4)
    expect(historySummary([],6000,30,'cpu')).toMatchObject({current:null,average:null,peak:null,validCount:0,totalCount:0})
    expect(historySummary([point(1,1000,1,1),point(2,2000,null,1)],2000,30,'cpu').current).toBeNull()
  })
  it('uses authoritative union, keeps duplicate names and does not invent exclusive shared values',()=>{
    const payload=sample()
    const model=projectDashboard([tab('t'),tab('u',true)],{a,b,c,d:missing},payload)
    expect(model.totals).toEqual({cpu:2,memoryBytes:140*1024})
    expect(model.groups.map(g=>g.id)).toEqual(['t','u'])
    expect(model.groups[0]).toMatchObject({cpu:2,memoryBytes:40960,crossTab:{cpu:2,memoryBytes:40960},partial:true})
    expect(model.groups[1]).toMatchObject({archived:true,memoryBytes:40960,partial:false})
    expect(model.groups[0].accounts).toEqual(expect.arrayContaining([expect.objectContaining({id:'a',state:'shared',cpu:null,memoryBytes:null}),expect.objectContaining({id:'c',state:'closed',cpu:null}),expect.objectContaining({id:'d',state:'unavailable',cpu:null})]))
    expect(model.buckets.shared.memoryBytes).toBe(40960)
    expect(model.systemMemory?.availableBytes).toBeNull()
  })
  it('keeps absent details and partial CPU explicit and rejects stale closed projections',()=>{
    const payload=sample()
    payload.measurement.truncated=true
    payload.measurement.coverage.cpuComplete=false
    payload.measurement.tabs=[]
    const model=projectDashboard([tab('t')],{a:{...a,status:'closed'},d:missing},payload)
    expect(model.totals).toEqual({cpu:null,memoryBytes:140*1024})
    expect(model.groups[0]).toMatchObject({cpu:null,memoryBytes:null,partial:true})
    expect(model.groups[0].accounts.map(x=>[x.state,x.cpu])).toEqual([['closed',null],['unavailable',null]])
    expect(projectDashboard([],{},null).totals).toEqual({cpu:null,memoryBytes:null})
  })
  it('never presents a partial GPU CPU subtotal as complete when a new GPU process appears',()=>{
    const service=new MetricsAccumulator()
    const mib=1024*1024
    const rows=[{pid:1,creationTime:100,type:'Browser',cpu:{percentCPUUsage:1},memory:{workingSetSize:100*1024}},{pid:2,creationTime:100,type:'GPU',cpu:{percentCPUUsage:2},memory:{workingSetSize:50*1024}}]
    const input:MetricInput={rows,accounts:[],before:[],after:[],shellBefore:null,shellAfter:null,mainPid:1,at:1000,monotonicMs:1000,uptimeMs:1000,systemMemory:{total:1000,free:400}}
    service.sample(input)
    const next=[...rows,{pid:3,creationTime:2000,type:'GPU',cpu:{percentCPUUsage:0},memory:{workingSetSize:30*1024}}]
    const partial=service.sample({...input,rows:next,at:2000,monotonicMs:2000,uptimeMs:2000})
    expect(partial.measurement.coverage).toMatchObject({cpuComplete:false,processComplete:true})
    expect(partial.measurement.capabilities.gpuProcess).toBe('partial')
    expect(partial.aggregate.gpuCpu).toBe(2)
    const model=projectDashboard([],{},partial)
    expect(model.totals).toEqual({cpu:null,memoryBytes:180*mib})
    expect(model.gpu).toEqual({cpu:null,memoryBytes:80*mib,state:'partial'})
    expect(historySummary(partial.history,2000,30,'cpu').current).toBeNull()
    const complete=service.sample({...input,rows:next,at:3000,monotonicMs:3000,uptimeMs:3000})
    expect(projectDashboard([],{},complete).gpu).toEqual({cpu:2,memoryBytes:80*mib,state:'measured'})
    expect(projectDashboard([],{},null).gpu).toEqual({cpu:null,memoryBytes:null,state:'unavailable'})
  })
  it('sorts missing values last in both directions and ties by stable id',()=>{
    const rows:DashboardRow[]=[{id:'b',name:'Same',cpu:0,memoryBytes:2,state:'measured'},{id:'c',name:'Same',cpu:null,memoryBytes:null,state:'unavailable'},{id:'a',name:'Same',cpu:0,memoryBytes:1,state:'measured'}]
    for(const direction of ['asc','desc'] as const) expect([...rows].sort(compareDashboardRows('cpu',direction,'en')).map(r=>r.id)).toEqual(['a','b','c'])
    expect([...rows].sort(compareDashboardRows('memoryBytes','desc','en')).map(r=>r.id)).toEqual(['b','a','c'])
  })
  it('uses renderer receive age and never calls an expired or hidden sample live',()=>{
    expect(dashboardFreshness(null,100,false)).toBe('paused')
    expect(dashboardFreshness(null,100,true)).toBe('loading')
    expect(dashboardFreshness(100,3099,true)).toBe('live')
    expect(dashboardFreshness(100,3100,true)).toBe('stale')
    expect(dashboardFreshness(100,99,true)).toBe('stale')
    expect(dashboardFreshness(100,200,false)).toBe('paused')
  })
  it('localizes every performance label',()=>{
    for(const locale of LOCALES) for(const key of performanceKeys) expect(performanceText(locale,key).trim().length).toBeGreaterThan(0)
    expect(LOCALES.map(locale=>performanceText(locale,'title'))).toEqual(['Desempenho','Performance','Rendimiento','性能'])
  })
})
