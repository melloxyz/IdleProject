// EE3 proof constants only. No installed extension is allowed to execute.
export const PROBE_URL = 'https://extension.invalid/'
export const probeCsp = "default-src 'none'; script-src 'none'; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"
export function probePartition(id: string): string {
  if (/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.exec(id)?.[0] !== id) throw new Error('invalid-probe-id')
  return 'idleproject-extension-probe-' + id
}
export function permitsProbeRequest(url: string, resource: string, initial: boolean): boolean {
  return initial && url === PROBE_URL && resource === 'mainFrame'
}
export async function withProbeDeadline<T>(work: Promise<T>, milliseconds: number, terminate: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error('extension-probe-timeout'))
        try { terminate() } catch { /* The owner also disposes the probe in finally. */ }
      }, milliseconds)
    })
    return await Promise.race([work, timeout])
  } finally { clearTimeout(timer) }
}
