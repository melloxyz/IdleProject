import { BrowserWindow, type WebContents } from 'electron'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { liveViews } from './views'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error('Security verification: ' + message)
}

async function waitFor(predicate: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error('Timed out: ' + label)
}

async function rejected(contents: WebContents, expression: string): Promise<boolean> {
  return contents.executeJavaScript('Promise.resolve().then(() => ' + expression + ').then(() => false, () => true)')
}

export async function verifyCoreSecurity(chrome: BrowserWindow, preload: string): Promise<void> {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end('<!doctype html><title>IdleProject security fixture</title><p>Local test</p>')
  })
  let foreign: BrowserWindow | undefined
  let popup: BrowserWindow | undefined
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    assert(addr && typeof addr !== 'string', 'loopback fixture unavailable')
    const url = 'http://127.0.0.1:' + addr.port + '/'
    const contents = chrome.webContents
    await waitFor(() => Boolean(contents.getURL()) && !contents.isLoadingMainFrame(), 'shell load')
    assert(await contents.executeJavaScript('Boolean(document.querySelector("#root")?.children.length)'), 'React shell did not mount')
    assert(await contents.executeJavaScript('window.idleproject.getState().then(s => s.version === 1)'), 'legitimate shell IPC denied')
    assert(await rejected(contents, 'window.idleproject.dispatch({type:"prefs/theme",theme:"invalid"})'), 'malformed action accepted')
    assert(await rejected(contents, 'window.idleproject.clearSession("missing")'), 'unknown session accepted')
    assert(await rejected(contents, 'window.idleproject.dispatch({type:"tab/create",name:"bad",baseUrl:"file:///secret"})'), 'unsafe URL accepted')

    foreign = new BrowserWindow({ show: false, webPreferences: {
      preload, partition: 'security-foreign', sandbox: true, contextIsolation: true, nodeIntegration: false
    } })
    await foreign.loadURL(url)
    assert(await foreign.webContents.executeJavaScript('typeof window.idleproject === "object"'), 'foreign preload probe unavailable')
    assert(await rejected(foreign.webContents, 'window.idleproject.getState()'), 'foreign renderer received state')
    foreign.destroy()
    foreign = undefined

    const accountId: string = await contents.executeJavaScript('(async()=>{const a=window.idleproject;const s=await a.dispatch({type:"tab/create",name:"Local fixture",baseUrl:' +
      JSON.stringify(url) + '});const t=s.tabs.find(t=>t.name==="Local fixture");const n=await a.dispatch({type:"account/create",tabId:t.id});const id=n.tabs.find(v=>v.id===t.id).accountOrder[0];await a.dispatch({type:"account/setStatus",id,status:"running"});return id})()')
    const game = liveViews().get(accountId)?.view.webContents
    assert(game, 'real game view missing')
    await waitFor(() => game.getURL() === url && !game.isLoadingMainFrame(), 'game view load')
    assert(await game.executeJavaScript('typeof window.idleproject === "undefined" && typeof require === "undefined"'), 'privileged bridge leaked into game')
    assert(await game.executeJavaScript('navigator.permissions.query({name:"geolocation"}).then(p=>p.state==="denied")'), 'geolocation not denied')
    assert(await game.executeJavaScript('Notification.requestPermission().then(p=>p==="denied")', true), 'notification permission not denied')
    assert(await rejected(contents, 'window.idleproject.navigate({kind:"load",accountId:' + JSON.stringify(accountId) + ',url:"file:///secret"})'), 'unsafe navigation accepted')
    assert(await game.executeJavaScript('window.open("data:text/html,blocked","_blank") === null', true), 'unsafe popup accepted')

    game.once('did-create-window', win => { popup = win })
    await game.executeJavaScript('window.open(' + JSON.stringify(url) + ',"_blank") !== null', true)
    await waitFor(() => Boolean(popup), 'allowed popup creation')
    assert(popup, 'allowed popup missing')
    const child = popup.webContents
    await waitFor(() => child.getURL() === url && !child.isLoadingMainFrame(), 'popup load')
    assert(child.session === game.session, 'popup escaped account partition')
    assert(await child.executeJavaScript('typeof window.idleproject === "undefined" && window.open("data:text/html,blocked","_blank") === null', true), 'nested popup policy missing')
    popup.destroy()
    popup = undefined
    await contents.executeJavaScript('window.idleproject.dispatch({type:"account/setStatus",id:' + JSON.stringify(accountId) + ',status:"closed"})')
    const before = contents.getURL()
    await contents.executeJavaScript('void (location.href=' + JSON.stringify(url) + ')')
    await new Promise(resolve => setTimeout(resolve, 200))
    assert(contents.getURL() === before, 'shell navigation escaped trusted document')
    console.log('Verified core security: trusted IPC, malformed payloads, foreign sender, remote bridge isolation, permissions, popup partition and recursive policy, shell navigation')
  } finally {
    if (foreign && !foreign.isDestroyed()) foreign.destroy()
    if (popup && !popup.isDestroyed()) popup.destroy()
    server.closeAllConnections()
    server.close()
  }
}
