import { BrowserWindow, session, type Session } from 'electron'
import { randomUUID } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { PROBE_URL, probeCsp, probePartition, permitsProbeRequest, withProbeDeadline } from '../../shared/extensions/isolationPolicy'
import { configureSessionPolicy } from '../securityPolicy'
import { partitionForAccount } from '../../shared/partition'

type Probe = { window: BrowserWindow; ses: Session; cleanup: () => Promise<void> }

// Only invoked in isolated verification mode. There is deliberately no API taking
// extension source, manifest, path, URL or script text from an installed package.
async function createProbe(): Promise<Probe> {
  const ses = session.fromPartition(probePartition(randomUUID()), { cache: false })
  assert.equal(ses.isPersistent(), false)
  configureSessionPolicy(ses, false)
  let first = true
  ses.webRequest.onBeforeRequest((details, callback) => {
    const allow = permitsProbeRequest(details.url, details.resourceType, first)
    if (allow) first = false
    callback({ cancel: !allow })
  })
  ses.on('will-download', event => event.preventDefault())
  ses.protocol.handle('https', req => req.url === PROBE_URL
    ? new Response('<!doctype html><title>EE3 synthetic isolation probe</title>', {
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': probeCsp, 'cache-control': 'no-store' }
    })
    : new Response(null, { status: 403 }))
  const window = new BrowserWindow({
    show: false, webPreferences: {
      session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false,
      nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false, webSecurity: true,
      allowRunningInsecureContent: false, webviewTag: false, devTools: false,
      navigateOnDragDrop: false, disableDialogs: true, backgroundThrottling: false
    }
  })
  const contents = window.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-frame-navigate', event => event.preventDefault())
  contents.on('will-redirect', event => event.preventDefault())
  contents.on('will-attach-webview', event => event.preventDefault())
  const terminate = () => { if (!window.isDestroyed()) window.destroy() }
  const cleanup = async () => {
    terminate()
    await ses.clearStorageData()
    assert.equal((await ses.cookies.get({})).length, 0, 'probe session cleanup incomplete')
    await ses.clearCache()
    await ses.closeAllConnections()
    // Keep network denial registered even after disposal; no session reuse.
    ses.protocol.unhandle('https')
  }
  try {
    await withProbeDeadline(window.loadURL(PROBE_URL), 8_000, terminate)
    return { window, ses, cleanup }
  } catch (error) {
    await cleanup()
    throw error
  }
}

export async function verifyExtensionIsolation(shell: BrowserWindow): Promise<void> {
  // The fixture uses only loopback; never probes a real game or external server.
  let hits = 0
  const server = createServer((_req, res) => { hits++; res.end('blocked') })
  const probes: Probe[] = []
  const game = session.fromPartition(partitionForAccount(randomUUID()))
  const terminate = (probe: Probe) => { if (!probe.window.isDestroyed()) probe.window.destroy() }
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    assert(addr && typeof addr !== 'string')
    const url = 'http://127.0.0.1:' + addr.port + '/'
    await game.cookies.set({ url: PROBE_URL, name: 'game', value: 'synthetic-game' })
    const a = await createProbe()
    probes.push(a)
    const b = await createProbe()
    probes.push(b)
    const ac = a.window.webContents, bc = b.window.webContents
    assert.notEqual(a.ses, b.ses)
    assert.notEqual(a.ses, game)
    assert.notEqual(a.ses, shell.webContents.session)
    assert.notEqual(ac.getOSProcessId(), shell.webContents.getOSProcessId())
    assert.notEqual(ac.getOSProcessId(), bc.getOSProcessId())
    assert.equal(await ac.executeJavaScript('typeof require==="undefined" && typeof process==="undefined" && typeof window.idleproject==="undefined" && typeof window.electron==="undefined"'), true)
    assert.equal(await ac.executeJavaScript('navigator.permissions.query({name:"geolocation"}).then(p=>p.state==="denied")'), true)
    assert.equal(await ac.executeJavaScript('Notification.requestPermission().then(p=>p==="denied")', true), true)
    assert.equal(await ac.executeJavaScript('window.open("about:blank")===null', true), true)
    assert.equal((await a.ses.cookies.get({ url: PROBE_URL })).length, 0)
    await ac.executeJavaScript('localStorage.setItem("probe","alpha"); document.cookie="probe=alpha; Secure; Path=/"')
    await bc.executeJavaScript('localStorage.setItem("probe","beta"); document.cookie="probe=beta; Secure; Path=/"')
    assert.equal(await ac.executeJavaScript('localStorage.getItem("probe")'), 'alpha')
    assert.equal(await bc.executeJavaScript('localStorage.getItem("probe")'), 'beta')
    assert.equal((await a.ses.cookies.get({ url: PROBE_URL, name: 'probe' }))[0]?.value, 'alpha')
    assert.equal((await b.ses.cookies.get({ url: PROBE_URL, name: 'probe' }))[0]?.value, 'beta')
    assert.equal((await game.cookies.get({ url: PROBE_URL, name: 'probe' })).length, 0)
    assert.equal((await game.cookies.get({ url: PROBE_URL, name: 'game' }))[0]?.value, 'synthetic-game')
    const probeScript = '(async()=>{const target=' + JSON.stringify(url) + ';' +
      'const denied=await fetch(target).then(()=>false,()=>true);' +
      'const workerDenied=await new Promise(resolve=>{try{const u=URL.createObjectURL(new Blob(["postMessage(1)"],{type:"text/javascript"}));const w=new Worker(u);w.onmessage=()=>{w.terminate();resolve(false)};w.onerror=e=>{e.preventDefault();w.terminate();resolve(true)};URL.revokeObjectURL(u);setTimeout(()=>{w.terminate();resolve(false)},500)}catch{resolve(true)}});' +
      'const socketDenied=await new Promise(resolve=>{try{const ws=new WebSocket(target.replace("http:","ws:"));ws.onopen=()=>{ws.close();resolve(false)};ws.onerror=()=>resolve(true);setTimeout(()=>{ws.close();resolve(false)},500)}catch{resolve(true)}});return denied&&workerDenied&&socketDenied})()'
    assert.equal(await withProbeDeadline(ac.executeJavaScript(probeScript), 5_000, () => terminate(a)), true)
    // Defense in depth: Chromium request gate independently denies session fetch.
    await assert.rejects(withProbeDeadline(a.ses.fetch(url), 3_000, () => terminate(a)))
    await ac.executeJavaScript('void(location.href=' + JSON.stringify(url) + ')')
    await new Promise(resolve => setTimeout(resolve, 150))
    assert.equal(ac.getURL(), PROBE_URL)
    assert.equal(hits, 0)
    // Explicit renderer failure must not impact the shell or the other probe.
    const gone = once(ac, 'render-process-gone')
    ac.forcefullyCrashRenderer()
    await withProbeDeadline(gone, 5_000, () => terminate(a))
    terminate(a)
    assert.equal(await bc.executeJavaScript('localStorage.getItem("probe")'), 'beta')
    assert.equal(await shell.webContents.executeJavaScript('typeof window.idleproject==="object"'), true)
    await assert.rejects(withProbeDeadline(bc.executeJavaScript('new Promise(()=>{})'), 250, () => terminate(b)), /extension-probe-timeout/)
    assert.equal(b.window.isDestroyed(), true)
    console.log('Verified EE3 synthetic renderer isolation: no Node/preload, distinct processes and sessions, denied permissions, network, worker, popup and navigation, crash containment and deadline disposal')
  } finally {
    try { await Promise.all(probes.map(p => p.cleanup())) }
    finally {
      try { await game.clearStorageData() }
      finally { await new Promise<void>(resolve => server.close(() => resolve())) }
    }
  }
}
