import { expect, it } from 'vitest'
import { compactAccount, compactTab, recoverNotice } from './compactMetrics'
import type { MetricsPayload } from './metricsAccounting'

const tab={tabId:'x',associated:{cpu:0,memoryBytes:1024},crossTabProcessCount:1,runningAccounts:2,attributedAccounts:2}
const sample={perAccount:{a:{state:'shared',cpu:42,memoryBytes:100}},measurement:{tabs:[tab],coverage:{processComplete:true,cpuComplete:true}}} as unknown as MetricsPayload
it('never assigns a shared process to an individual account',()=>{
  expect(compactAccount(sample,'a')).toEqual(['N/A','N/A','shared'])
  expect(compactAccount(sample,'missing')[2]).toBe('unavailable')
})
it('uses the associated tab total once and indicates overlap',()=>{
  expect(compactTab(sample,'x',2)).toEqual(['0.0%','1.0 KB',false,true])
  expect(compactTab(sample,'y',2)[0]).toBe('N/A')
  expect(compactTab(sample,'x',3)[2]).toBe(true)
  expect(compactTab(null,'x',2)[0]).toBe('N/A')
})
it('requires two consecutive complete samples to dismiss a stale notice',()=>{
  expect(recoverNotice(2,true)).toBe(1)
  expect(recoverNotice(1,false)).toBe(2)
  expect(recoverNotice(1,true)).toBe(0)
  expect(recoverNotice(0,false)).toBe(0)
})

it('distinguishes stale, paused, warmup and valid zero readings',()=>{
  const value={...sample,perAccount:{a:{...sample.perAccount.a,state:'warmup' as const,cpu:0,memoryBytes:0}}}
  expect(compactAccount(value,'a')).toEqual(['N/A','0 B','warmup'])
  expect(compactAccount(value,'a',true)).toEqual(['N/A','N/A','stale'])
  expect(compactAccount(value,'a',false,true)[2]).toBe('paused')
  expect(compactAccount({...value,perAccount:{a:{...value.perAccount.a,state:'measured'}}},'a')[0]).toBe('0.0%')
})
it('retains valid RAM on a partial CPU interval and rejects missing attribution',()=>{
  const partial={...sample.measurement,coverage:{...sample.measurement.coverage,cpuComplete:false}}
  expect(compactTab({...sample,measurement:partial},'x',2)).toEqual(['N/A','1.0 KB',true,true])
  const missing={...partial,tabs:[{...sample.measurement.tabs[0],attributedAccounts:1}]}
  expect(compactTab({...sample,measurement:missing},'x',2).slice(0,2)).toEqual(['N/A','N/A'])
})
