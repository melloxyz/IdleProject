import { app, dialog, type BrowserWindow, type Session } from 'electron'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { t, type MessageKey } from '@shared/i18n'
import { hubText, type HubKey } from '@shared/catalog/hubView'
import { LOCALES } from '@shared/types'
import type { WorkspaceSnapshot } from '@shared/types'
import { liveViews } from './views'

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
function assert(value: unknown, label: string): asserts value {
  if (!value) throw new Error('E2E: ' + label)
}
export async function verifyUi(win: BrowserWindow): Promise<void> {
  const wc = win.webContents
  const run = (js: string) => wc.executeJavaScript(js, true)
  const state = () => run('window.idleproject.getState()') as Promise<WorkspaceSnapshot>
  const until = async (fn: () => Promise<unknown>, label: string) => {
    for (let i=0;i<100;i++) { if (await fn()) return; await wait(100) }
    throw new Error('E2E timeout: '+label)
  }
  const click = async (key: MessageKey, scope = 'body') => {
    const label = t((await state()).locale,key)
    const js = '(()=>{const root=document.querySelector('+JSON.stringify(scope)+');if(!root)return false;const el=[...root.querySelectorAll("button,[role=button]")].find(e=>!e.disabled&&e.getAttribute("aria-disabled")!=="true"&&(e.getAttribute("aria-label")==='+JSON.stringify(label)+'||e.textContent.trim()==='+JSON.stringify(label)+'));if(!el)return false;el.click();return true})()'
    await until(()=>run(js),'button '+key)
  }
  const clickHub = async (key: HubKey, scope = '#games-hub') => {
    const label = hubText((await state()).locale,key)
    await until(()=>run('(()=>{const root=document.querySelector('+JSON.stringify(scope)+');if(!root)return false;const b=[...root.querySelectorAll("button")].find(e=>!e.disabled&&(e.getAttribute("aria-label")==='+JSON.stringify(label)+'||e.textContent.trim()==='+JSON.stringify(label)+'));if(!b)return false;b.click();return true})()'),'Hub '+key)
  }
  const fill = async (index: number, value: string) => {
    await until(()=>run('(()=>{const el=document.querySelectorAll("[role=dialog] input")[ '+index+' ];if(!el)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,'+JSON.stringify(value)+');el.dispatchEvent(new Event("input",{bubbles:true}));return true})()'),'input '+index)
  }
  const server=createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>UI fixture</title><p>Game fixture</p>')})
  const originalSave=dialog.showSaveDialog, originalOpen=dialog.showOpenDialog, originalMessage=dialog.showMessageBox, originalError=dialog.showErrorBox
  try {
    server.listen(0,'127.0.0.1');await once(server,'listening')
    const address=server.address();assert(address&&typeof address!=='string','fixture address')
    const url='http://127.0.0.1:'+address.port+'/'
    await until(()=>run('Boolean(document.querySelector("#games-hub") && !document.querySelector("[role=dialog]"))'),'initial Games Hub')
    await until(()=>run('document.querySelector("#games-hub").textContent.includes("Fixture Alpha") && document.querySelector("#games-hub").textContent.includes("Fixture Beta")'),'synthetic catalog')
    assert(await run('!document.querySelector("#games-hub").textContent.includes("Fixture Disabled")'),'disabled catalog entry visible')
    await until(()=>run('Boolean(document.querySelector("[aria-label=Parceiros]")) && document.querySelector("[aria-label=Parceiros]").textContent.includes("Fixture Beta") && document.querySelector("[aria-label=Parceiros]").textContent.includes("Patrocinado")'),'explicit partner placement')
    assert(await run('!document.querySelector("[aria-label=Parceiros]").textContent.includes("Fixture Alpha")'),'editorial game in partner placement')
    await until(()=>run('Boolean(document.querySelector(\'[data-game-id="fixture-beta"] [data-cover-theme="rpg"]\'))'),'category-based missing-cover fallback')
    // With a partner section the first editorial cover may be outside the lazy-load viewport.
    // Exercise the real scrolling behavior, rather than requiring offscreen artwork to load.
    await until(()=>run('(()=>{const b=[...document.querySelectorAll("#games-hub button")].find(e=>e.textContent.includes("Fixture Alpha"));if(!b)return false;b.scrollIntoView({block:"center",behavior:"instant"});return true})()'),'scroll to editorial artwork')
    await until(()=>run('[...document.querySelectorAll("#games-hub button")].some(b=>b.textContent.includes("Fixture Alpha") && [...b.querySelectorAll("img")].some(i=>i.complete && i.naturalWidth>0))'),'verified local artwork')
    const curated = await run('window.idleproject.getCatalogSnapshot().then(s=>s.catalog.entries.filter(e=>!e.id.startsWith("fixture-") && e.enabled && e.image?.kind==="asset").map(e=>({id:e.id,name:e.name})))') as {id:string;name:string}[]
    for (const game of curated) {
      const query = JSON.stringify(game.name)
      const image = await run('window.idleproject.getCatalogImage('+JSON.stringify(game.id)+')') as string | null
      assert(typeof image==='string' && /^data:image\/(png|jpeg|webp);base64,/.test(image),'bundled artwork IPC '+game.id)
      assert(await run('(async()=>{const i=new Image();i.src='+JSON.stringify(image)+';await i.decode();return i.naturalWidth>0 && i.naturalHeight>0})()'),'bundled artwork decode '+game.id)
      await until(()=>run('(()=>{const b=[...document.querySelectorAll("#games-hub button")].find(e=>e.textContent.includes('+query+'));if(!b)return false;b.scrollIntoView({block:"center",behavior:"instant"});return true})()'),'scroll to '+game.id)
      await until(()=>run('[...document.querySelectorAll("#games-hub button")].some(b=>b.textContent.includes('+query+') && [...b.querySelectorAll("img")].some(i=>i.complete && i.naturalWidth>0))'),'bundled card '+game.id)
      await until(()=>run('(()=>{const b=[...document.querySelectorAll("#games-hub button")].find(e=>e.textContent.includes('+query+'));if(!b)return false;b.click();return true})()'),'open curated details '+game.id)
      await until(()=>run('Boolean(document.querySelector("[data-game-details]") && document.querySelector("[data-game-support]") && document.querySelector("[data-game-info]"))'),'organized details '+game.id)
      await until(()=>run('Boolean(document.querySelector("[data-game-details] img")?.naturalWidth>0)'),'detail cover '+game.id)
      assert(await run('document.activeElement?.hasAttribute("data-game-title") && document.querySelector("#games-hub").scrollTop===0'),'details focus and scroll reset '+game.id)
      assert(await run('document.querySelector("[data-primary-game-link]").textContent.includes('+JSON.stringify(hubText((await state()).locale,'supportAction'))+')'),'support CTA '+game.id)
      assert(await run('document.querySelector("[data-primary-game-link]").tagName==="BUTTON" && document.querySelector("[data-official-game-link]").tagName==="BUTTON" && !document.querySelector("#games-hub a")'),'internal launch controls '+game.id)
      const entry=await run('window.idleproject.getCatalogSnapshot().then(s=>s.catalog.entries.find(e=>e.id==='+JSON.stringify(game.id)+'))') as {canonicalUrl:string;referral?:{url:string}}
      for (const mode of ['primary','official']) {
        await run('document.querySelector("[data-'+mode+'-game-link]").click()')
        await until(()=>run('document.querySelector("[data-launch-url]")?.textContent==='+JSON.stringify(mode==='primary'?entry.referral?.url??entry.canonicalUrl:entry.canonicalUrl)),'exact '+mode+' launch destination '+game.id)
        assert((await state()).tabs.length===0,'unconfirmed dialog mutated workspace')
        await click('cancel','[role=dialog]')
        await until(()=>run('!document.querySelector("[role=dialog]")'),'cancel launch')
      }
      assert((await state()).tabs.length===0,'curated details created workspace tabs')
      await clickHub('back')
    }
    console.log('Verified '+curated.length+' bundled game covers through real IPC, Chromium decode and visible cards')
    await run('document.querySelector("#games-hub").scrollTop=0')
    const setSearch = (value:string) => run('(()=>{const el=document.querySelector("#games-hub input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,'+JSON.stringify(value)+');el.dispatchEvent(new Event("input",{bubbles:true}));return true})()')
    await setSearch('unmatched-query')
    await until(()=>run('!document.querySelector("#games-hub").textContent.includes("Fixture Alpha")'),'search no results')
    await clickHub('clear')
    await until(()=>run('document.querySelector("#games-hub").textContent.includes("Fixture Alpha")'),'clear filters')
    await run('(()=>{const el=document.querySelector("#games-hub select");el.value="rpg";el.dispatchEvent(new Event("change",{bubbles:true}))})()')
    await until(()=>run('!document.querySelector("#games-hub").textContent.includes("Fixture Alpha") && document.querySelector("#games-hub").textContent.includes("Fixture Beta")'),'category filter')
    await clickHub('clear')
    await until(()=>run('(()=>{const b=[...document.querySelectorAll("[aria-label=Parceiros] button")].find(e=>e.textContent.includes("Fixture Beta"));if(!b)return false;b.click();return true})()'),'partner details')
    await until(()=>run('document.querySelector("#games-hub").textContent.includes("Patrocinio demonstrativo")'),'partner disclosure')
    await clickHub('back')
    await until(()=>run('(()=>{const b=[...document.querySelectorAll("#games-hub button")].find(e=>e.textContent.includes("Fixture Alpha"));if(!b)return false;b.click();return true})()'),'details')
    await until(()=>run('document.querySelector("#games-hub").textContent.includes("https://example.com/fixture-alpha?ref=fixture")'),'explicit referral disclosure')
    assert(await run('!document.querySelector("#games-hub a") && !!document.querySelector("[data-primary-game-link]") && !!document.querySelector("[data-official-game-link]")'),'internal referral and official buttons')
    assert((await state()).tabs.length===0,'catalog browsing created workspace tabs')
    // The synthetic HTTPS origin is intercepted only on newly created test account
    // sessions. Real game sites and real referral registration are never contacted.
    const fixtureUrl='https://example.com/fixture-alpha'
    const visits:string[]=[]
    const captureSession=(ses:Session) => {
      ses.protocol.handle('https', req=>{
        if(req.url!==fixtureUrl && req.url!==fixtureUrl+'?ref=fixture') return new Response('blocked',{status:403})
        visits.push(req.url)
        return new Response('<!doctype html><title>Catalog launch fixture</title><p>Isolated game</p>',{headers:{'content-type':'text/html; charset=utf-8'}})
      })
    }
    app.on('session-created',captureSession)
    try {
      const confirmLaunch=async (mode:'primary'|'official',name:string,url:string) => {
        await run('document.querySelector("[data-'+mode+'-game-link]").click()')
        await until(()=>run('document.querySelector("[data-launch-url]")?.textContent==='+JSON.stringify(url)),'launch confirmation destination')
        await fill(0,name)
        const confirm=hubText((await state()).locale,'launchConfirm')
        await until(()=>run('(()=>{const b=[...document.querySelectorAll("[role=dialog] button")].find(b=>!b.disabled&&b.textContent.trim()==='+JSON.stringify(confirm)+');if(!b)return false;b.click();return true})()'),'confirm internal launch')
        await until(async()=>Object.values((await state()).accounts).some(a=>a.name===name),'named account created')
        const account=Object.values((await state()).accounts).find(a=>a.name===name)!
        await until(async()=>liveViews().get(account.id)?.view.webContents.getURL()===url && !liveViews().get(account.id)?.view.webContents.isLoadingMainFrame(),'internal native navigation '+name)
        await until(()=>run('!document.querySelector("#games-hub") && !document.querySelector("[role=dialog]")'),'internal stage after launch')
        assert(account.status==='running' && account.homeUrl===fixtureUrl && account.url===fixtureUrl,'canonical account state')
        assert(visits.includes(url),'actual fixture request not observed')
        return account
      }
      const a=await confirmLaunch('primary','Referral player',fixtureUrl+'?ref=fixture')
      const first=liveViews().get(a.id)!.view.webContents
      await first.executeJavaScript('localStorage.setItem("catalog-account","first")')
      await click('newTab','header')
      await until(()=>run('Boolean(document.querySelector("#games-hub"))'),'return to Hub for additional account')
      await until(()=>run('(()=>{const b=document.querySelector(\'[data-game-id="fixture-alpha"]\');if(!b)return false;b.click();return true})()'),'return to game details')
      const b=await confirmLaunch('official','Official player',fixtureUrl)
      assert(a.tabId===b.tabId && (await state()).tabs.length===1,'duplicate game tab created')
      assert(first===liveViews().get(a.id)?.view.webContents,'existing view replaced')
      const second=liveViews().get(b.id)!.view.webContents
      assert(await second.executeJavaScript('localStorage.getItem("catalog-account")')===null,'account storage leaked')
      assert(await first.executeJavaScript('localStorage.getItem("catalog-account")')==='first','existing session lost')
      await run('window.idleproject.dispatch('+JSON.stringify({type:'account/setStatus',id:a.id,status:'closed'})+')')
      await until(async()=>!liveViews().has(a.id),'close referral account')
      await run('window.idleproject.dispatch('+JSON.stringify({type:'account/setStatus',id:a.id,status:'running'})+')')
      await until(async()=>liveViews().get(a.id)?.view.webContents.getURL()===fixtureUrl && !liveViews().get(a.id)?.view.webContents.isLoadingMainFrame(),'restart uses canonical URL')
      assert((await state()).accounts[a.id].url===fixtureUrl,'referral persisted')
      assert(visits.filter(u=>u===fixtureUrl+'?ref=fixture').length===1,'referral reapplied')
      await run('window.idleproject.dispatch('+JSON.stringify({type:'tab/delete',id:a.tabId,wipeAccounts:true})+')')
      await until(async()=>!(await state()).tabs.length && !liveViews().has(a.id) && !liveViews().has(b.id),'cleanup launch fixtures')
      await until(()=>run('Boolean(document.querySelector("#games-hub"))'),'Hub after cleanup')
    } finally { app.removeListener('session-created',captureSession) }
    console.log('Verified internal referral and official launches, isolated named accounts, tab reuse, and canonical restart')
    for (const locale of LOCALES) {
      await run('window.idleproject.dispatch('+JSON.stringify({type:'prefs/locale',locale})+')')
      await until(()=>run('document.querySelector("#games-hub h1")?.textContent==='+JSON.stringify(hubText(locale,'title'))),'Hub locale '+locale)
    }
    await run('window.idleproject.dispatch({type:"prefs/locale",locale:"pt"})')
    await run('window.idleproject.dispatch({type:"prefs/theme",theme:"light"})')
    await until(()=>run('document.documentElement.classList.contains("light") && Boolean(document.querySelector("#games-hub"))'),'light Hub')
    await run('window.idleproject.dispatch({type:"prefs/theme",theme:"dark"})')
    await clickHub('manual')
    await until(()=>run('document.querySelectorAll("[role=dialog] input").length===2'),'manual dialog')
    assert(await run('[...document.querySelectorAll("[role=dialog] input")].every(e=>e.value==="")'),'manual game prefilled')
    await until(()=>run('document.querySelector("footer").textContent.includes('+JSON.stringify('v'+app.getVersion())+')'),'visible runtime version')
    assert(await run('window.idleproject.getVersion().then(v=>v==='+JSON.stringify(app.getVersion())+')'),'IPC version mismatch')
    await fill(0,'E2E Game');await fill(1,'file:///blocked')
    await until(async()=>run('Array.from(document.querySelectorAll("[role=dialog] button")).some(b=>b.textContent.trim()==='+JSON.stringify(t((await state()).locale,'create'))+' && b.disabled)'),'invalid URL disabled')
    await fill(1,url);await click('create','[role=dialog]')
    await until(async()=> (await state()).tabs.some(tab=>tab.name==='E2E Game'),'create game')
    const tabId=(await state()).tabs.find(tab=>tab.name==='E2E Game')!.id
    await click('addAccount','aside')
    await fill(0,'E2E Player');await click('create','[role=dialog]')
    await until(async()=>Object.values((await state()).accounts).some(a=>a.name==='E2E Player'),'create account')
    const accountId=Object.values((await state()).accounts).find(a=>a.name==='E2E Player')!.id
    await click('startAccount','main')
    await until(async()=>liveViews().get(accountId)?.view.webContents.getURL()===url && !liveViews().get(accountId)?.view.webContents.isLoadingMainFrame(),'start account')
    await until(()=>run('!document.querySelector("#games-hub")'),'game stage after manual creation')
    const native = liveViews().get(accountId)!.view
    await native.webContents.executeJavaScript('localStorage.setItem("hub-session","retained");window.hubTicks=0;setInterval(()=>window.hubTicks++,50)')
    await click('newTab','header')
    await until(()=>run('Boolean(document.querySelector("#games-hub"))'),'Hub via plus')
    await until(async()=>!native.getVisible(),'native game hidden')
    const ticks=await native.webContents.executeJavaScript('window.hubTicks')
    await wait(350)
    assert(await native.webContents.executeJavaScript('window.hubTicks')>ticks,'background game stopped')
    assert((await state()).accounts[accountId].status==='running' && liveViews().get(accountId)?.view===native,'Hub recreated or stopped account')
    await clickHub('return','body > #root header')
    await until(async()=>native.getVisible(),'native game restored')
    assert(await native.webContents.executeJavaScript('localStorage.getItem("hub-session")')==='retained','Hub lost session')
    await run('window.idleproject.dispatch('+JSON.stringify({type:'account/setPoppedOut',id:accountId,poppedOut:true})+')')
    await until(async()=>Boolean(liveViews().get(accountId)?.poppedOut),'native popout')
    await click('newTab','header')
    await until(()=>run('Boolean(document.querySelector("#games-hub"))'),'Hub with popout')
    assert(native.getVisible() && Boolean(liveViews().get(accountId)?.poppedOut),'Hub hid popout')
    await run('window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))')
    await until(()=>run('!document.querySelector("#games-hub")'),'Escape returns game')
    await run('window.idleproject.dispatch('+JSON.stringify({type:'account/setPoppedOut',id:accountId,poppedOut:false})+')')
    await until(async()=>native.getVisible() && !liveViews().get(accountId)?.poppedOut,'pop-in restored')
    await run('window.idleproject.dispatch('+JSON.stringify({type:'tab/close',id:tabId})+')')
    await until(()=>run('Boolean(document.querySelector("#games-hub"))'),'all archived Hub')
    assert((await state()).accounts[accountId].status==='running','archiving stopped account')
    await run('window.idleproject.dispatch('+JSON.stringify({type:'tab/reopen',id:tabId})+')')
    await until(()=>run('!document.querySelector("#games-hub")'),'reopen game')
    await until(async()=>native.getVisible(),'reopened native view')
    console.log('Verified Games Hub startup, catalog details/search/filter/locales/theme, manual URL, background ticks, popout, Escape and archive/reopen')
    await click('layoutSingle','header')
    await until(async()=> (await state()).tabs.find(tab=>tab.id===tabId)?.layout==='single','change layout')
    await click('settings','header')
    await until(()=>run('Boolean(document.querySelector("[role=dialog]"))'),'settings')
    await until(async () => run('Array.from(document.querySelectorAll("[role=tab]")).some(b=>b.textContent.trim()==='+JSON.stringify(t((await state()).locale,'updates'))+')'), 'updates tab')
    const selectTab = async (key: MessageKey) => {
      const label = t((await state()).locale, key)
      await until(() => run('(()=>{const el=[...document.querySelectorAll("[role=tab]")].find(e=>e.textContent.trim()==='+JSON.stringify(label)+');if(!el)return false;el.click();return true})()'), 'tab '+key)
    }
    await selectTab('updates')
    await until(async () => run('document.querySelector("[role=dialog]").textContent.includes('+JSON.stringify(t((await state()).locale,'updateDevelopment'))+')'), 'updater disabled in isolated verification')
    assert(await run('window.idleproject.getUpdateStatus().then(s=>s.phase==="disabled" && s.reason==="development")'), 'disabled updater IPC status')
    await run('window.idleproject.updateCommand("apply")')
    assert(await run('window.idleproject.getUpdateStatus().then(s=>s.phase==="disabled")'), 'disabled updater accepted install')
    await selectTab('settingsGeneral')

    await click('themeLight','[role=dialog]')
    await until(async()=> (await state()).theme==='light' && await run('document.documentElement.classList.contains("light")'),'change theme')
    // Exercise actual IPC and persistence via settings controls; only native dialog responses are stubbed.
    const exported=join(app.getPath('userData'),'e2e-export.json')
    const invalid=join(app.getPath('userData'),'e2e-invalid.json')
    dialog.showSaveDialog=async()=>({canceled:false,filePath:exported})
    await click('exportWorkspace','[role=dialog]')
    await until(async()=>{try {return JSON.parse(await readFile(exported,'utf8')).tabs.some((tab:{id:string})=>tab.id===tabId)}catch{return false}},'export workspace')
    await writeFile(invalid,JSON.stringify({version:999}))
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[invalid]})
    let errors=0
    dialog.showErrorBox=()=>{errors++}
    await click('importWorkspace','[role=dialog]')
    await until(async()=>errors===1,'invalid import rejected')
    assert((await state()).accounts[accountId]?.status==='running','invalid import modified workspace')
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[exported]})
    dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})
    await click('importWorkspace','[role=dialog]')
    await until(async()=> (await state()).accounts[accountId]?.status==='closed' && !liveViews().has(accountId),'valid import closed account')
    await click('themeDark','[role=dialog]')
    await until(async()=> (await state()).theme==='dark','restore theme')
    await click('save','[role=dialog]')
    await until(()=>run('!document.querySelector("[role=dialog]")'),'settings close')
    // Cleanup synthetic workspace before the independent security regression fixture.
    await run('window.idleproject.dispatch('+JSON.stringify({type:'tab/delete',id:tabId,wipeAccounts:false})+')')
    console.log('Verified UI E2E: version, invalid URL, create game/account, start, layout, theme, export, invalid/valid import, settings close')
  } finally {
    dialog.showSaveDialog=originalSave;dialog.showOpenDialog=originalOpen;dialog.showMessageBox=originalMessage;dialog.showErrorBox=originalError
    server.closeAllConnections();server.close()
  }
}
