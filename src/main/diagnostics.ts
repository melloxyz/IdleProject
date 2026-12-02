import { app, shell } from 'electron'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { DiagnosticLog } from '@shared/diagnosticLog'
import type { DiagnosticEvent } from '@shared/resilience'

let log: DiagnosticLog | undefined
let warned = false
const directory = () => join(app.getPath('userData'), 'diagnostics')

export function recordDiagnostic(event: DiagnosticEvent, code?: unknown): void {
  log ??= new DiagnosticLog(directory())
  void log.write(event, code).catch(() => {
    if (!warned) { warned = true; console.error('Local diagnostics unavailable') }
  })
}
export function flushDiagnostics(): Promise<void> { return log?.flush() ?? Promise.resolve() }
export async function openDiagnostics(): Promise<boolean> {
  try {
    await mkdir(directory(), { recursive: true })
    return (await shell.openPath(directory())) === ''
  } catch { return false }
}
