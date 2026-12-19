import { afterEach, describe, expect, it } from 'vitest'
import { useAppStore } from '../renderer/src/store'
import { emptySnapshot } from './workspace'
import { MetricsAccumulator } from './metricsAccounting'
import type { Account, WorkspaceSnapshot } from './types'

const account=(id:string,tabId='game',status:Account['status']='running'):Account=>({id,tabId,status,name:id,color:'#fff',url:'https://example.invalid',homeUrl:'https://example.invalid',muted:false,zoomFactor:1,lastActivityAt:null,poppedOut:false,freeBounds:null})
const a=account('a'), b=account('b')
function setup(){
 const snapshot:WorkspaceSnapshot={...emptySnapshot(),accounts:{a,b}}
 const accumulator=new MetricsAccumulator()
 const measurement=accumulator.sample({rows:[{pid:1,creationTime:1,type:'Browser',cpu:{percentCPUUsage:0},memory:{workingSetSize:100}}],accounts:[a,b],before:[],after:[],shellBefore:null,shellAfter:null,mainPid:1,at:1000,monotonicMs:1000,uptimeMs:1000,systemMemory:{total:1000,free:500}})
 // The detail cap can omit accounts even though their group/aggregate is present.
 delete measurement.perAccount.b
 measurement.measurement.truncated=true
 useAppStore.setState({snapshot,hydrated:true,metrics:null,metricsReceivedAt:null,metricsPaused:false})
 useAppStore.getState().setMetrics(measurement)
 return {snapshot,measurement}
}
afterEach(()=>useAppStore.setState({snapshot:emptySnapshot(),hydrated:false,page:'catalog',metrics:null,metricsReceivedAt:null,metricsPaused:false}))
describe('renderer metric snapshot invalidation',()=>{
 it.each([
  ['added account',{a,b,c:account('c')}],
  ['removed omitted account',{a}],
  ['omitted account status changed',{a,b:{...b,status:'closed' as const}}],
  ['omitted account tab changed',{a,b:{...b,tabId:'other'}}],
  ['same-size membership replacement',{a,c:account('c')}],
  ['measured account status changed',{a:{...a,status:'closed' as const},b}]
 ] as const)('invalidates immediately for %s',(_label,accounts)=>{
  const {snapshot}=setup()
  useAppStore.getState().setSnapshot({...snapshot,accounts})
  expect(useAppStore.getState().metrics).toBeNull()
  expect(useAppStore.getState().metricsReceivedAt).toBeNull()
  expect(useAppStore.getState().metricsPaused).toBe(false)
 })
 it('retains sample for same account map, equivalent map or non-topology changes',()=>{
  const {snapshot,measurement}=setup()
  const received=useAppStore.getState().metricsReceivedAt
  for(const accounts of [snapshot.accounts,{a:{...a},b:{...b}},{a:{...a,name:'renamed',muted:true,zoomFactor:1.5},b:{...b,lastActivityAt:42,poppedOut:true}}]){
   useAppStore.getState().setSnapshot({...snapshot,accounts})
   expect(useAppStore.getState().metrics).toBe(measurement)
   expect(useAppStore.getState().metricsReceivedAt).toBe(received)
  }
 })
 it('accepts the next real sample after invalidation, without faking a pause',()=>{
  const {snapshot,measurement}=setup()
  useAppStore.getState().setSnapshot({...snapshot,accounts:{a,b,c:account('c')}})
  const fresh={...measurement,sequence:measurement.sequence+1}
  useAppStore.getState().setMetrics(fresh)
  expect(useAppStore.getState().metrics).toBe(fresh)
  expect(useAppStore.getState().metricsReceivedAt).not.toBeNull()
  expect(useAppStore.getState().metricsPaused).toBe(false)
 })
})
