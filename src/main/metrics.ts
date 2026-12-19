import { app, webContents, type WebContents, type WebContentsView } from 'electron'
import { MetricsAccumulator, type ViewObservation, type ViewRef } from '@shared/metricsAccounting'
import type { Account, MetricsPayload } from '@shared/types'

const startedAt=performance.now()
const accumulator=new MetricsAccumulator()
type LiveViews=Map<string,{view:WebContentsView;lastActivityAt:number|null}>
type Options={accounts:Readonly<Record<string,Pick<Account,'id'|'tabId'|'status'|'lastActivityAt'>>>;shell:WebContents|null}

function observe(contents:WebContents|null):ViewRef|null {
  try {
    if(!contents || contents.isDestroyed() || contents.isCrashed())return null
    const pid=contents.getOSProcessId()
    if(!Number.isSafeInteger(pid) || pid<=0)return null
    return {pid,generation:contents.id}
  } catch { return null }
}

function observeViews(views:LiveViews):ViewObservation[]{
  const result:ViewObservation[]=[]
  for(const [accountId,live] of views){
    const ref=observe(live.view.webContents)
    if(ref)result.push({...ref,accountId,lastActivityAt:live.lastActivityAt})
  }
  return result
}

// Other app-owned renderers (popups, developer tools, etc.) can share a PID.
function observeOther(views:readonly ViewObservation[],shell:ViewRef|null):ViewRef[]|null {
  try {
    const known=new Set(views.map(view=>view.generation))
    if(shell)known.add(shell.generation)
    return webContents.getAllWebContents().filter(contents=>!known.has(contents.id))
      .map(observe).filter((ref):ref is ViewRef=>ref!==null)
  }catch{return null}
}

export function pauseMetrics():void { accumulator.pause() }
export function resetMetrics():void { accumulator.reset() }

/** No game DOM/network access and no independent sampling timer. */
export function collectMetrics(views:LiveViews,options:Options):MetricsPayload {
  const before=observeViews(views)
  const shellBefore=observe(options.shell)
  const otherBefore=observeOther(before,shellBefore)
  const rows=app.getAppMetrics()
  const after=observeViews(views)
  const shellAfter=observe(options.shell)
  const otherAfter=observeOther(after,shellAfter)
  let systemMemory:unknown=null
  try { systemMemory=process.getSystemMemoryInfo() } catch { /* unavailable on this platform */ }
  const monotonicMs=performance.now()
  return accumulator.sample({
    rows,accounts:Object.values(options.accounts),before,after,shellBefore,shellAfter,otherBefore,otherAfter,
    mainPid:process.pid,at:Date.now(),monotonicMs,uptimeMs:monotonicMs-startedAt,systemMemory
  })
}
