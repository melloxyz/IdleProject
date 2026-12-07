import { app, shell } from 'electron'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { DiagnosticLog } from '@shared/diagnosticLog'
import { DiagnosticThrottle } from '@shared/diagnosticCodes'
import type { DiagnosticEvent } from '@shared/resilience'
import { readSupportDiagnostics, type SupportDiagnosticsResult } from './supportDiagnostics'

let log: DiagnosticLog | undefined
let warned = false
const throttle = new DiagnosticThrottle()
const directory = () => join(app.getPath('userData'), 'diagnostics')

export function recordDiagnostic(event: DiagnosticEvent, code?: unknown): void {
  if (!throttle.allow(event, performance.now())) return
  log ??= new DiagnosticLog(directory())
  void log.write(event, code).catch(() => {
    if (!warned) { warned = true; console.error('Local diagnostics unavailable') }
  })
}
export function flushDiagnostics(): Promise<void> { return log?.flush() ?? Promise.resolve() }
let collection:Promise<SupportDiagnosticsResult>|undefined
/** Only call after explicit opt-in from a trusted support request. Coalesce concurrent reads. */
export function collectSupportDiagnostics():Promise<SupportDiagnosticsResult>{
  if(collection)return collection
  const task=(async():Promise<SupportDiagnosticsResult>=>{
    let timer:ReturnType<typeof setTimeout>|undefined
    try{
      const flushed=await Promise.race([
        flushDiagnostics().then(()=>true),
        new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),1500)})
      ])
      if(!flushed)return {status:'unavailable',events:[]}
      return await readSupportDiagnostics(app.getPath('userData'))
    }catch{return {status:'unavailable',events:[]}}
    finally{if(timer!==undefined)clearTimeout(timer)}
  })()
  collection=task.finally(()=>{collection=undefined})
  return collection
}
export async function openDiagnostics(): Promise<boolean> {
  try {
    await mkdir(directory(), { recursive: true })
    return (await shell.openPath(directory())) === ''
  } catch { return false }
}
