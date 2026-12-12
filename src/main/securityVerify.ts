import { app, BrowserWindow, type WebContents } from 'electron'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { trustedContentsSender } from './securityPolicy'
import { join } from 'node:path'
import { diagnosticDefinition } from '@shared/diagnosticCodes'
import { coreSecurityEvidence, type CoreCheckId } from '@shared/securityEvidence'
import { flushDiagnostics } from './diagnostics'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { applyStage, liveViews } from './views'
import { guardAccountPrivacyProfile } from './accountPrivacyVerify'

class SecurityAssertionError extends Error {}

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new SecurityAssertionError('Security verification: ' + message)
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

/** Exercise the real sender adapter with actual IPC events. No app API or user session is exposed. */
async function verifyOwnedSubframe(url: string): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'idleproject-as1-frame-'))
  const channel = 'idleproject:as1-frame-probe'
  let fixture: BrowserWindow | undefined
  try {
    const preload = join(directory, 'probe.cjs')
    await writeFile(preload, "const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('as1Probe',()=>ipcRenderer.invoke('idleproject:as1-frame-probe'))", { flag: 'wx' })
    // Verification-only window: allow the one synthetic preload in child frames
    // so the negative control actually reaches IPC. The production shell is unchanged.
    fixture = new BrowserWindow({ show: false, webPreferences: {
      preload, partition: 'as1-frame-' + randomUUID(), sandbox: true, contextIsolation: true,
      nodeIntegration: false, nodeIntegrationInSubFrames: true, webSecurity: true,
      allowRunningInsecureContent: false, webviewTag: false
    } })
    const contents = fixture.webContents
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-attach-webview', event => event.preventDefault())
    contents.on('will-frame-navigate', event => { if (event.url !== url && event.url !== 'about:blank') event.preventDefault() })
    contents.on('will-redirect', event => event.preventDefault())
    contents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    contents.session.setPermissionCheckHandler(() => false)
    contents.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: details.url !== url }))
    let topCalls = 0
    let childCalls = 0
    let childSameDocument = false
    contents.ipc.handle(channel, event => {
      if (event.sender === contents && event.senderFrame === contents.mainFrame) topCalls++
      else if (event.sender === contents && event.senderFrame) {
        childCalls++
        childSameDocument = event.senderFrame.url === url
      }
      if (!trustedContentsSender(event, contents, url)) throw new Error('IPC request rejected')
      return 'synthetic-ok'
    })
    await fixture.loadURL(url)
    assert(await contents.executeJavaScript('typeof as1Probe === "function" && typeof require === "undefined" && typeof process === "undefined"'), 'fixture main preload unavailable or raw Node exposed')
    assert(await contents.executeJavaScript('as1Probe().then(v => v === "synthetic-ok")'), 'fixture main frame rejected')
    await contents.executeJavaScript(`new Promise((resolve,reject)=>{const frame=document.createElement('iframe');frame.onload=()=>resolve(true);frame.onerror=()=>reject(new Error('fixture frame load failed'));frame.src=${JSON.stringify(url)};document.body.append(frame)})`)
    await waitFor(() => contents.mainFrame.frames.some(frame => frame.url === url), 'same-document child frame')
    const child = contents.mainFrame.frames.find(frame => frame.url === url)
    assert(child && child !== contents.mainFrame, 'fixture child missing')
    assert(await child.executeJavaScript('typeof as1Probe === "function" && typeof require === "undefined" && typeof process === "undefined"'), 'fixture child preload unavailable or raw Node exposed')
    assert(await child.executeJavaScript('as1Probe().then(()=>false, error=>String(error).includes("IPC request rejected"))'), 'same-document child IPC accepted')
    assert(topCalls === 1 && childCalls === 1 && childSameDocument, 'IPC negative control did not reach owned same-document child handler')
    console.log('AS1 actual owned same-document subframe IPC rejection PASS')
  } finally {
    if (fixture && !fixture.isDestroyed()) fixture.destroy()
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
  }
}

export async function verifyCoreSecurity(chrome: BrowserWindow, preload: string): Promise<void> {
  const serveFixture = () => createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end('<!doctype html><title>IdleProject security fixture</title><p>Local test</p>')
  })
  const server = serveFixture()
  const frameServer = serveFixture()
  let foreign: BrowserWindow | undefined
  let popup: BrowserWindow | undefined
  const completed: CoreCheckId[] = []
  let active: CoreCheckId = 'core.shell-csp'
  let interrupted: { id: CoreCheckId; status: 'fail' | 'error' } | undefined
  const next = (id: CoreCheckId): void => { completed.push(active); active = id }
  const started = Date.now()
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    assert(addr && typeof addr !== 'string', 'loopback fixture unavailable')
    const url = 'http://127.0.0.1:' + addr.port + '/'
    frameServer.listen(0, '127.0.0.1')
    await once(frameServer, 'listening')
    const frameAddr = frameServer.address()
    assert(frameAddr && typeof frameAddr !== 'string', 'second loopback fixture unavailable')
    const frameUrl = 'http://127.0.0.1:' + frameAddr.port + '/'
    const noPrivilegedGlobals = 'typeof window.idleproject === "undefined" && typeof require === "undefined" && typeof process === "undefined" && typeof module === "undefined" && typeof Buffer === "undefined" && typeof ipcRenderer === "undefined"'
    const contents = chrome.webContents
    await waitFor(() => Boolean(contents.getURL()) && !contents.isLoadingMainFrame(), 'shell load')
    assert(await contents.executeJavaScript('Boolean(document.querySelector("#root")?.children.length)'), 'React shell did not mount')
    assert(await contents.executeJavaScript('window.idleproject.getState().then(s => s.version === 1)'), 'legitimate shell IPC denied')
    assert(await contents.executeJavaScript('typeof require === "undefined" && typeof process === "undefined" && typeof ipcRenderer === "undefined"'), 'shell page received raw privileged globals')
    // Verification-only observation of an ordinary packaged shell. No Inspector
    // modules, devtools access, IPC surface or production activation is added.
    if(process.env.IDLEPROJECT_AS3_PACKAGED_INSPECTOR_CHECK==='1'){
      assert(app.isPackaged&&process.argv.includes('--verify-isolation')&&process.env.IDLEPROJECT_VERIFY_RESULT==='1'&&process.env.IDLEPROJECT_UI_INSPECTOR==='1','AS3 packaged Inspector probe requires isolated hostile-flag verification')
      guardAccountPrivacyProfile(app.getPath('userData'))
      const inspectorAbsent=()=>contents.executeJavaScript(`!document.querySelector('[data-di1-tool],[data-di1-stage],[data-di1-native-frame],[data-di1-stage-header],[data-di2-source],.di1-dock,.di3-panel')&&!document.documentElement.classList.contains('di1-inspecting')&&!performance.getEntriesByType('resource').some(e=>/devtools\\/ui-inspector|di1-vite-cache/.test(e.name))`)
      assert(await inspectorAbsent(),'AS3 packaged Inspector markers or modules present')
      contents.sendInputEvent({type:'keyDown',keyCode:'U',modifiers:['control','shift']})
      contents.sendInputEvent({type:'keyUp',keyCode:'U',modifiers:['control','shift']})
      await new Promise(resolve=>setTimeout(resolve,200))
      assert(await inspectorAbsent(),'AS3 packaged hostile flag or shortcut activated Inspector')
      console.log('AS3 PACKAGED INSPECTOR PASS: hostile flag and shortcut did not activate Inspector')
    }
    assert(await contents.executeJavaScript(`new Promise(resolve => {
      const script = document.createElement('script');
      const marker = '__idleproject_as1_inline_probe';
      delete window[marker];
      let timer;
      const finish = ok => { clearTimeout(timer); document.removeEventListener('securitypolicyviolation', onViolation); script.remove(); delete window[marker]; resolve(ok); };
      const onViolation = event => { if (event.blockedURI === 'inline' && (event.effectiveDirective === 'script-src-elem' || event.effectiveDirective === 'script-src')) finish(window[marker] === undefined); };
      document.addEventListener('securitypolicyviolation', onViolation);
      timer = setTimeout(() => finish(false), 2000);
      script.textContent = 'window.' + marker + '=true';
      document.head.append(script);
    })`), 'shell CSP did not block inline script')
    console.log('AS1 shell bridge and inline-script CSP PASS')
    next('core.foreign-ipc')
    assert(await rejected(contents, 'window.idleproject.dispatch({type:"prefs/theme",theme:"invalid"})'), 'malformed action accepted')
    assert(await rejected(contents, 'window.idleproject.clearSession("missing")'), 'unknown session accepted')
    assert(await rejected(contents, 'window.idleproject.dispatch({type:"tab/create",name:"bad",baseUrl:"file:///secret"})'), 'unsafe URL accepted')

    assert(await rejected(contents, 'window.idleproject.updateCommand({url:"https://evil.invalid"})'), 'invalid updater command accepted')
    assert(await contents.executeJavaScript('window.idleproject.getCatalogSnapshot().then(s=>[1,2].includes(s.catalog.schemaVersion))'), 'catalog snapshot IPC denied')
    assert(await contents.executeJavaScript('window.idleproject.refreshCatalog("manual").then(s=>s.error==="offline")'), 'verification catalog network gate failed')
    assert(await contents.executeJavaScript('window.idleproject.getCatalogImage("missing").then(v=>v===null)'), 'unknown catalog image accepted')
    assert(await rejected(contents, 'window.idleproject.refreshCatalog("https://evil.invalid")'), 'invalid catalog mode accepted')
    assert(await rejected(contents, 'window.idleproject.getCatalogImage("../secret")'), 'invalid catalog ID accepted')
    assert(await rejected(contents, 'window.idleproject.launchCatalogGame({id:"fixture-alpha",name:"X",referral:true,revision:0,url:"https://example.com/evil"},crypto.randomUUID())'), 'catalog launch arbitrary URL accepted')
    assert(await rejected(contents, 'window.idleproject.launchCatalogGame({id:"fixture-alpha",name:"X",referral:true,revision:0},crypto.randomUUID())'), 'stale catalog revision accepted')
    foreign = new BrowserWindow({ show: false, webPreferences: {
      preload, partition: 'security-foreign', sandbox: true, contextIsolation: true, nodeIntegration: false
    } })
    await foreign.loadURL(url)
    assert(await foreign.webContents.executeJavaScript('typeof window.idleproject === "object"'), 'foreign preload probe unavailable')
    assert(await rejected(foreign.webContents, 'window.idleproject.getState()'), 'foreign renderer received state')
    assert(await rejected(foreign.webContents, 'window.idleproject.reportRuntimeIssue("renderer-operation")'), 'foreign renderer could write diagnostics')
    assert(await rejected(contents, 'window.idleproject.reportRuntimeIssue("https://private.invalid/secret")'), 'arbitrary diagnostic payload accepted')
    assert(await contents.executeJavaScript('window.idleproject.marketplaceCommand({kind:"inspect"}).then(s=>s.status==="unconfigured"&&s.catalog===null&&!s.fresh)'), 'Marketplace verification root gate failed')
    assert(await rejected(contents, 'window.idleproject.marketplaceCommand({kind:"refresh",url:"https://evil.invalid"})'), 'Marketplace arbitrary URL accepted')
    assert(await rejected(contents, 'window.idleproject.marketplaceCommand({kind:"install"})'), 'Marketplace mutation accepted')
    assert(await rejected(contents, 'window.idleproject.marketplaceInstall({kind:"install",url:"https://evil.invalid"})'), 'Marketplace arbitrary download accepted')
    assert(await rejected(foreign.webContents, 'window.idleproject.marketplaceInstall({kind:"install",id:"example.panel",sha256:"a".repeat(64),catalogDigest:"b".repeat(64),previousDigest:null})'), 'foreign renderer reached Marketplace install')
    assert(await contents.executeJavaScript('window.idleproject.marketplaceInstall({kind:"install",id:"example.panel",sha256:"a".repeat(64),catalogDigest:"b".repeat(64),previousDigest:null}).then(s=>s.status==="failed")'), 'unconfigured Marketplace allowed install')
    assert(await rejected(foreign.webContents, 'window.idleproject.marketplaceCommand({kind:"inspect"})'), 'foreign renderer reached Marketplace')
    assert(await rejected(foreign.webContents, 'window.idleproject.extensionCommand({kind:"list"})'), 'foreign renderer reached extension registry')
    // AS3: correctly shaped mutations must still be rejected at the sender boundary,
    // not merely by schema validation or the lack of an installed package.
    const foreignMutations=[
      'window.idleproject.extensionCommand({kind:"enable",id:"example.panel",digest:"a".repeat(64),accountId:"a0b1c2d3-e4f5-4678-9abc-0123456789ab"})',
      'window.idleproject.extensionCommand({kind:"disable",id:"example.panel",digest:"a".repeat(64),accountId:"a0b1c2d3-e4f5-4678-9abc-0123456789ab"})',
      'window.idleproject.extensionCommand({kind:"remove",id:"example.panel",digest:"a".repeat(64)})',
      'window.idleproject.companionCommand({kind:"enable",accountId:"a0b1c2d3-e4f5-4678-9abc-0123456789ab"})'
    ]
    for(const command of foreignMutations)assert(await foreign.webContents.executeJavaScript('Promise.resolve().then(()=>'+command+').then(()=>false,e=>String(e).includes("IPC request rejected"))'),'AS3 foreign Mod mutation reached handler')
    assert(await rejected(contents,'window.idleproject.extensionCommand({kind:"enable",id:"example.panel",digest:"a".repeat(64),accountId:"a0b1c2d3-e4f5-4678-9abc-0123456789ab",permissions:["game.state.read"]})'),'AS3 shell supplied arbitrary permissions')
    console.log('AS3 real IPC foreign Mod mutations and shell-supplied permission escalation rejected PASS')
    assert(await rejected(foreign.webContents, 'window.idleproject.companionCommand({kind:"status",accountId:"a0b1c2d3-e4f5-4678-9abc-0123456789ab"})'), 'foreign renderer reached companion')
    assert(await rejected(contents, 'window.idleproject.companionCommand({kind:"read",accountId:"a0b1c2d3-e4f5-4678-9abc-0123456789ab",script:"secret"})'), 'arbitrary companion script accepted')
    assert(await rejected(contents, 'window.idleproject.extensionCommand({kind:"pick",path:"file:///secret"})'), 'arbitrary package path accepted')
    assert(await rejected(foreign.webContents, 'window.idleproject.getSupportMetadata()'), 'foreign renderer received support metadata')
    assert(await rejected(foreign.webContents, 'window.idleproject.prepareSupportReport({draft:{kind:"bug",summary:"Test",description:"Test",expected:"",steps:""},selection:{},format:"json"})'), 'foreign renderer prepared support report')
    assert(await rejected(foreign.webContents, 'window.idleproject.exportSupportReport({id:crypto.randomUUID(),action:"copy"})'), 'foreign renderer exported support report')
    assert(await rejected(foreign.webContents, 'window.idleproject.invalidateSupportReport()'), 'foreign renderer invalidated support report')
    assert(await rejected(foreign.webContents, 'window.idleproject.openSecurityPolicy()'), 'foreign renderer opened security policy')
    assert(await rejected(contents, 'window.idleproject.openSecurityPolicy("https://example.invalid")'), 'arbitrary security policy URL accepted')
    assert(await rejected(contents, 'window.idleproject.openSecurityPolicy({report:"synthetic"})'), 'security policy accepted report payload')
    assert(await rejected(contents, 'window.idleproject.exportSupportReport({id:crypto.randomUUID(),action:"copy",content:"injected"})'), 'arbitrary export payload accepted')
    assert(await rejected(foreign.webContents, 'window.idleproject.preparePublicSupportReport({purpose:"public",draft:{kind:"bug",summary:"Test",description:"Test",expected:"",steps:""},selection:{}})'), 'foreign renderer prepared public support report')
    assert(await rejected(foreign.webContents, 'window.idleproject.handoffPublicSupportReport({id:crypto.randomUUID(),acknowledged:true})'), 'foreign renderer initiated public handoff')
    assert(await rejected(foreign.webContents, 'window.idleproject.retryPublicSupportReport({id:crypto.randomUUID(),acknowledged:true})'), 'foreign renderer retried public handoff')
    assert(await rejected(contents, 'window.idleproject.handoffPublicSupportReport({id:crypto.randomUUID(),acknowledged:true,url:"https://example.invalid"})'), 'arbitrary public destination accepted')
    assert(await rejected(contents, 'window.idleproject.retryPublicSupportReport({id:crypto.randomUUID(),acknowledged:false})'), 'unacknowledged public retry accepted')
    assert(await rejected(contents, 'window.idleproject.preparePublicSupportReport({purpose:"public",draft:{kind:"bug",summary:"Test",description:"Test",expected:"",steps:""},selection:{},content:"injected"})'), 'arbitrary public report content accepted')
    assert(await rejected(foreign.webContents, 'window.idleproject.getUpdateStatus()'), 'foreign renderer received update status')
    assert(await rejected(foreign.webContents, 'window.idleproject.updateCommand("apply")'), 'foreign renderer reached updater')
    assert(await rejected(foreign.webContents, 'window.idleproject.getCatalogSnapshot()'), 'foreign renderer received catalog')
    assert(await rejected(foreign.webContents, 'window.idleproject.refreshCatalog("manual")'), 'foreign renderer reached catalog transport')
    assert(await rejected(foreign.webContents, 'window.idleproject.getCatalogImage("missing")'), 'foreign renderer reached catalog assets')
    assert(await rejected(foreign.webContents, 'window.idleproject.launchCatalogGame({id:"fixture-alpha",name:"X",referral:true,revision:Number.MAX_SAFE_INTEGER},crypto.randomUUID())'), 'foreign renderer reached catalog launch')
    console.log('Verified trusted catalog IPC, offline verification gate and foreign sender rejection')
    foreign.destroy()
    foreign = undefined
    next('core.owned-subframe-ipc')
    await verifyOwnedSubframe(url)
    next('core.native-layout')

    const accountId: string = await contents.executeJavaScript('(async()=>{const a=window.idleproject;const s=await a.dispatch({type:"tab/create",name:"Local fixture",baseUrl:' +
      JSON.stringify(url) + '});const t=s.tabs.find(t=>t.name==="Local fixture");const n=await a.dispatch({type:"account/create",tabId:t.id});const id=n.tabs.find(v=>v.id===t.id).accountOrder[0];await a.dispatch({type:"account/setStatus",id,status:"running"});return id})()')
    const game = liveViews().get(accountId)?.view.webContents
    assert(game, 'real game view missing')
    await waitFor(() => game.getURL() === url && !game.isLoadingMainFrame(), 'game view load')
    const item = liveViews().get(accountId)!
    const frame = { x: 250, y: 100, width: 600, height: 400 }
    const panel = { accountId, frame, marquee: { ...frame, height: 30 }, contents: { ...frame, y: 130, height: 370 } }
    const stageReport = { stage: frame, overlayOpen: false, chromeEditable: false, panels: [panel] }
    applyStage(stageReport)
    assert(item.view.getVisible() && item.view.getBounds().height === 370, 'native layout not applied')
    applyStage({ ...stageReport, overlayOpen: true })
    assert(!item.view.getVisible(), 'overlay failed to hide game')
    applyStage(stageReport)
    assert(item.view.getVisible(), 'overlay close failed to restore game')
    const action = (value: unknown) => contents.executeJavaScript('window.idleproject.dispatch(' + JSON.stringify(value) + ')')
    await action({ type: 'account/setMuted', id: accountId, muted: true })
    await action({ type: 'account/setZoom', id: accountId, zoomFactor: 1.2 })
    assert(game.isAudioMuted() && Math.abs(game.getZoomFactor() - 1.2) < 0.01, 'native mute or zoom not updated')
    await action({ type: 'account/setPoppedOut', id: accountId, poppedOut: true })
    assert(item.poppedOut && !chrome.contentView.children.includes(item.view), 'pop-out failed')
    await action({ type: 'account/setPoppedOut', id: accountId, poppedOut: false })
    applyStage(stageReport)
    assert(!item.poppedOut && chrome.contentView.children.includes(item.view) && item.view.getVisible() && item.view.getBounds().height === 370, 'pop-in did not restore native view bounds')
    await action({ type: 'account/setMuted', id: accountId, muted: false })
    await action({ type: 'account/setZoom', id: accountId, zoomFactor: 1 })
    console.log('Verified real native layout, overlays, mute, zoom and pop-out/pop-in')
    next('core.game-frame')
    assert(await game.executeJavaScript(noPrivilegedGlobals), 'privileged bridge leaked into game')
    await game.executeJavaScript(`(() => { const frame = document.createElement('iframe'); frame.id = 'as1-untrusted-frame'; frame.src = ${JSON.stringify(frameUrl)}; document.body.append(frame); })()`)
    await waitFor(() => game.mainFrame.frames.some(frame => frame.url === frameUrl), 'cross-origin game frame load')
    const crossOrigin = game.mainFrame.frames.find(frame => frame.url === frameUrl)
    assert(crossOrigin && await crossOrigin.executeJavaScript(noPrivilegedGlobals), 'privileged globals leaked into game subframe')
    assert(await crossOrigin.executeJavaScript('(()=>{try{void parent.document;return false}catch(error){return error.name==="SecurityError"}})()'), 'cross-origin frame read parent document')
    assert(await game.executeJavaScript('(()=>{try{void document.getElementById("as1-untrusted-frame").contentWindow.document;return false}catch(error){return error.name==="SecurityError"}})()'), 'game read cross-origin frame document')
    await game.executeJavaScript('document.getElementById("as1-untrusted-frame").remove()')
    console.log('AS1 game and cross-origin subframe boundary PASS')
    next('core.permission-navigation')
    assert(await game.executeJavaScript('navigator.permissions.query({name:"geolocation"}).then(p=>p.state==="denied")'), 'geolocation not denied')
    assert(await game.executeJavaScript('Notification.requestPermission().then(p=>p==="denied")', true), 'notification permission not denied')
    assert(await rejected(contents, 'window.idleproject.navigate({kind:"load",accountId:' + JSON.stringify(accountId) + ',url:"file:///secret"})'), 'unsafe navigation accepted')
    assert(await game.executeJavaScript('window.open("data:text/html,blocked","_blank") === null', true), 'unsafe popup accepted')

    next('core.popup-policy')
    game.once('did-create-window', win => { popup = win })
    await game.executeJavaScript('window.open(' + JSON.stringify(url) + ',"_blank") !== null', true)
    await waitFor(() => Boolean(popup), 'allowed popup creation')
    assert(popup, 'allowed popup missing')
    const child = popup.webContents
    await waitFor(() => child.getURL() === url && !child.isLoadingMainFrame(), 'popup load')
    assert(child.session === game.session, 'popup escaped account partition')
    assert(await child.executeJavaScript(noPrivilegedGlobals), 'privileged globals leaked into popup')
    assert(await child.executeJavaScript('window.open("data:text/html,blocked","_blank") === null', true), 'nested popup policy missing')
    popup.destroy()
    popup = undefined
    next('core.recovery')
    // Real renderer crash, isolated loopback game. Recovery must retain its Chromium partition.
    await game.executeJavaScript('localStorage.setItem("h3-probe","retained")')
    let recoveredGame = game
    for (let attempt = 0; attempt < 3; attempt++) {
      const previous = recoveredGame
      previous.forcefullyCrashRenderer()
      await waitFor(() => {
        const candidate = liveViews().get(accountId)?.view.webContents
        return Boolean(candidate && candidate !== previous && !candidate.isDestroyed() && candidate.getURL() === url && !candidate.isLoadingMainFrame())
      }, 'bounded game recovery')
      recoveredGame = liveViews().get(accountId)!.view.webContents
      assert(await recoveredGame.executeJavaScript('localStorage.getItem("h3-probe")==="retained"'), 'recovery lost partition storage')
    }
    recoveredGame.forcefullyCrashRenderer()
    await waitFor(() => !liveViews().has(accountId), 'circuit breaker stops repeated crashes')
    assert(await contents.executeJavaScript('window.idleproject.getState().then(s => s.accounts[' + JSON.stringify(accountId) + '].status==="closed")'), 'circuit breaker did not close account')
    console.log('Verified real game renderer recovery, retained session storage and circuit breaker')
    // A manual restart must reset the circuit; closing during backoff cancels the retry.
    await contents.executeJavaScript('window.idleproject.dispatch({type:"account/setStatus",id:' + JSON.stringify(accountId) + ',status:"running"})')
    await waitFor(() => {
      const candidate = liveViews().get(accountId)?.view.webContents
      return Boolean(candidate && candidate.getURL() === url && !candidate.isLoadingMainFrame())
    }, 'manual restart after circuit opens')
    const manual = liveViews().get(accountId)!.view.webContents
    assert(await manual.executeJavaScript('localStorage.getItem("h3-probe")==="retained"'), 'manual restart lost storage')
    const gone = once(manual, 'render-process-gone')
    manual.forcefullyCrashRenderer()
    await gone
    await contents.executeJavaScript('window.idleproject.dispatch({type:"account/setStatus",id:' + JSON.stringify(accountId) + ',status:"closed"})')
    await new Promise(resolve => setTimeout(resolve, 1300))
    assert(!liveViews().has(accountId), 'cancelled retry resurrected a stopped account')
    console.log('Verified explicit restart and cancellation of pending recovery')
    await contents.executeJavaScript('window.idleproject.dispatch({type:"account/setStatus",id:' + JSON.stringify(accountId) + ',status:"closed"})')
    const before = contents.getURL()
    await contents.executeJavaScript('void (location.href=' + JSON.stringify(url) + ')')
    await new Promise(resolve => setTimeout(resolve, 200))
    assert(contents.getURL() === before, 'shell navigation escaped trusted document')
    const shellReload = once(contents, 'did-finish-load')
    contents.forcefullyCrashRenderer()
    await shellReload
    await waitFor(() => !contents.isCrashed() && !contents.isLoadingMainFrame(), 'shell renderer recovery')
    assert(await contents.executeJavaScript('window.idleproject.getState().then(s=>s.accounts[' + JSON.stringify(accountId) + '].status==="closed")'), 'shell recovery lost workspace state')
    console.log('Verified shell renderer recovery and retained workspace state')
    next('core.diagnostics')
    await flushDiagnostics()
    const raw = await readFile(join(app.getPath('userData'), 'diagnostics', 'events.jsonl'), 'utf8')
    const entries = raw.trim().split('\n').map(line => JSON.parse(line))
    for (const entry of entries) {
      const definition = diagnosticDefinition(entry.event)
      assert(definition && entry.diagnosticId === definition.id && entry.severity === definition.severity, 'invalid diagnostic metadata')
      assert(Object.keys(entry).every(key => ['at','event','diagnosticId','severity','code'].includes(key)), 'unexpected diagnostic field')
      assert(typeof entry.at === 'string' && Number.isFinite(Date.parse(entry.at)), 'invalid timestamp')
      assert(entry.code === undefined || (Number.isInteger(entry.code) && Math.abs(entry.code) <= 65536), 'invalid diagnostic code')
    }
    for (const event of ['startup','ipc-rejected','marketplace-install-failed','game-crash','game-retry','game-recovered','game-retry-exhausted','shell-crash']) {
      assert(entries.some(entry => entry.event === event), 'missing diagnostic: '+event)
    }
    assert(!raw.includes(accountId) && !raw.includes(url) && !raw.includes('private.invalid') && !raw.includes('file:///secret'), 'private context in diagnostic file')
    console.log('Verified F1 real IPC rejection, safe structured diagnostics, Marketplace failure, game/shell crash recovery')
    console.log('Verified core security: trusted IPC, malformed payloads, foreign sender, remote bridge isolation, permissions, popup partition and recursive policy, shell navigation')
    completed.push(active)
    assert(coreSecurityEvidence(completed).ok, 'incomplete core evidence')
  } catch (error) {
    interrupted = { id: active, status: error instanceof SecurityAssertionError ? 'fail' : 'error' }
    throw error
  } finally {
    console.log(JSON.stringify({ schemaVersion: 1, suite: 'electron-core', platform: process.platform, arch: process.arch, electron: process.versions.electron, version: app.getVersion(), packaged: app.isPackaged, durationMs: Date.now() - started, ...coreSecurityEvidence(completed, interrupted) }))
    if (foreign && !foreign.isDestroyed()) foreign.destroy()
    if (popup && !popup.isDestroyed()) popup.destroy()
    server.closeAllConnections()
    server.close()
    frameServer.closeAllConnections()
    frameServer.close()
  }
}
