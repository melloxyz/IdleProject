import { BrowserWindow, app, session } from 'electron'
import { partitionForAccount } from '@shared/partition'
import { isolationEvidence } from '@shared/securityEvidence'

function htmlPage(): Response {
  const body = `<!doctype html>
<html><head><meta charset="utf-8"><title>iso</title></head>
<body>
<script>
window.__read = () => ({
  local: localStorage.getItem('who'),
  session: sessionStorage.getItem('who')
})
window.__write = (value) => {
  localStorage.setItem('who', value)
  sessionStorage.setItem('who', value)
  document.cookie = 'who=' + value + '; path=/'
}
</script>
</body></html>`
  return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })
}

async function loadIsolated(accountId: string): Promise<BrowserWindow> {
  const partition = partitionForAccount(accountId)
  const ses = session.fromPartition(partition)
  ses.protocol.handle('idleproject-iso', () => htmlPage())
  const win = new BrowserWindow({
    show: false,
    width: 320,
    height: 240,
    webPreferences: {
      session: ses,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false
    }
  })
  await win.loadURL('idleproject-iso://probe/')
  return win
}

export async function verifyIsolation(): Promise<number> {
  await app.whenReady()
  const origin = 'https://example.invalid'
  const sessionA = session.fromPartition(partitionForAccount('verify-a'))
  const sessionB = session.fromPartition(partitionForAccount('verify-b'))

  await sessionA.cookies.set({ url: origin, name: 'sid', value: 'account-a', path: '/' })
  await sessionB.cookies.set({ url: origin, name: 'sid', value: 'account-b', path: '/' })

  const cookiesA = await sessionA.cookies.get({ url: origin })
  const cookiesB = await sessionB.cookies.get({ url: origin })
  const sidA = cookiesA.find((cookie) => cookie.name === 'sid')?.value
  const sidB = cookiesB.find((cookie) => cookie.name === 'sid')?.value

  let winA: BrowserWindow | undefined
  let winB: BrowserWindow | undefined
  try {
    winA = await loadIsolated('verify-a')
    winB = await loadIsolated('verify-b')
    await winA.webContents.executeJavaScript('window.__write("alpha")')
    await winB.webContents.executeJavaScript('window.__write("beta")')
    const readA = (await winA.webContents.executeJavaScript('window.__read()')) as { local: unknown; session: unknown }
    const readB = (await winB.webContents.executeJavaScript('window.__read()')) as { local: unknown; session: unknown }
    const result = isolationEvidence({
      cookies: [sidA, sidB],
      localStorage: [readA.local, readB.local],
      sessionStorage: [readA.session, readB.session]
    }, {
      cookies: ['account-a', 'account-b'],
      localStorage: ['alpha', 'beta'],
      sessionStorage: ['alpha', 'beta']
    })
    console.log(JSON.stringify(result))
    return result.ok ? 0 : 1
  } finally {
    if (winA && !winA.isDestroyed()) winA.destroy()
    if (winB && !winB.isDestroyed()) winB.destroy()
  }
}
