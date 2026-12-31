import assert from 'node:assert/strict'
import { BrowserWindow, app, session } from 'electron'
import { partitionForAccount } from '@shared/partition'
import { guardGameSession } from './gameSessionPolicy'
import { configureGameContents } from './securityPolicy'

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

async function verifyGameSessionLimits(): Promise<void> {
  const moon = 'https://idlepokemoon.com.br/login'
  const afk = 'https://pokeafk.io/'
  const redirect = 'https://fixture.invalid/redirect'
  const windows: BrowserWindow[] = []
  const denials: string[] = []
  let moonResponses = 0

  function create(accountId: string): BrowserWindow {
    const ses = session.fromPartition(partitionForAccount(accountId))
    ses.protocol.handle('https', ({ url }) => {
      if (url === redirect) return Response.redirect(moon)
      if (url === moon) moonResponses++
      return new Response('<title>Session policy fixture</title>', { headers: { 'content-type': 'text/html' } })
    })
    const win = new BrowserWindow({
      show: false,
      webPreferences: { session: ses, sandbox: true, nodeIntegration: false, contextIsolation: true }
    })
    windows.push(win)
    const allow = guardGameSession(accountId, win.webContents, error => denials.push(error.kind))
    configureGameContents(win.webContents, 'Session policy fixture', () => win, allow)
    return win
  }

  try {
    const first = create('verify-limit-a')
    const second = create('verify-limit-b')
    const third = create('verify-limit-c')
    const fourth = create('verify-limit-d')
    await Promise.all([first.loadURL(moon), second.loadURL(moon), third.loadURL(moon)])
    assert.equal(moonResponses, 3)
    await assert.rejects(fourth.loadURL(moon))
    assert.deepEqual(denials, ['sessions'])
    await assert.rejects(fourth.loadURL(redirect))
    assert.equal(denials.at(-1), 'sessions')
    assert.equal(moonResponses, 3)

    await first.loadURL(afk)
    const deniedPopup: unknown = await first.webContents.executeJavaScript(
      `window.open(${JSON.stringify(afk)}) === null`, true
    )
    assert.equal(deniedPopup, true)
    assert.equal(denials.at(-1), 'page')
    await fourth.loadURL(moon)
    assert.equal(moonResponses, 4)
  } finally {
    for (const win of windows) if (!win.isDestroyed()) win.destroy()
  }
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

  if (sidA !== 'account-a' || sidB !== 'account-b') {
    console.error('cookie isolation failed', { sidA, sidB })
    return 1
  }

  const winA = await loadIsolated('verify-a')
  const winB = await loadIsolated('verify-b')
  await winA.webContents.executeJavaScript('window.__write("alpha")')
  await winB.webContents.executeJavaScript('window.__write("beta")')
  const readA = (await winA.webContents.executeJavaScript('window.__read()')) as {
    local: string
    session: string
  }
  const readB = (await winB.webContents.executeJavaScript('window.__read()')) as {
    local: string
    session: string
  }

  winA.destroy()
  winB.destroy()

  if (readA.local !== 'alpha' || readB.local !== 'beta' || readA.session === readB.session) {
    console.error('storage isolation failed', { readA, readB })
    return 1
  }

  await verifyGameSessionLimits()

  console.log(
    JSON.stringify(
      {
        ok: true,
        primitive: 'session.fromPartition(persist:idleproject-account-{accountId})',
        cookies: { a: sidA, b: sidB },
        localStorage: { a: readA.local, b: readB.local }
      },
      null,
      2
    )
  )
  return 0
}
