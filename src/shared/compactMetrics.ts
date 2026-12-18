import type { MetricsPayload, MetricState } from './metricsAccounting'
import { selectAccountMetricLabels } from './metricsDisplay'
import { formatBytes, formatCpu } from './i18n'

export function compactAccount(payload:MetricsPayload|null,id:string,expired=false,paused=false):
  readonly [string,string,MetricState|'paused'] {
  const row=payload && Object.hasOwn(payload.perAccount,id) ? payload.perAccount[id] : undefined
  const state=paused?'paused':expired?'stale':row?.state??'unavailable'
  if(state!=='measured' && state!=='warmup')return ['N/A','N/A',state]
  const [cpu,ram]=selectAccountMetricLabels(payload,id)
  return [state==='warmup'?'N/A':cpu,ram,state]
}

export function compactTab(payload:MetricsPayload|null,id:string,running:number) {
  const measurement=payload?.measurement
  const tab=measurement?.tabs.find(item=>item.tabId===id)
  if(!tab || !measurement || !running || tab.runningAccounts!==running || tab.attributedAccounts!==running)
    return ['N/A','N/A',true,false] as const
  const {cpu,memoryBytes}=tab.associated
  const cpuOk=measurement.coverage.cpuComplete && cpu!==null && Number.isFinite(cpu) && cpu>=0
  const ramOk=measurement.coverage.processComplete && memoryBytes!==null && Number.isFinite(memoryBytes) && memoryBytes>=0
  return [cpuOk?formatCpu(cpu):'N/A',ramOk?formatBytes(memoryBytes):'N/A',
    !cpuOk||!ramOk,tab.crossTabProcessCount>0] as const
}

export function recoverNotice(remaining:number,complete:boolean){
  return remaining===0?0:complete?remaining-1:2
}
