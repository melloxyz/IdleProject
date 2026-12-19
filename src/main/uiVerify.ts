import { app, clipboard, dialog, shell, BrowserWindow, type Session, type WebContents } from 'electron'
import { companionText } from '@shared/extensions/companion'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { extensionText } from '@shared/extensions/centerText'
import { once } from 'node:events'
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { t, type MessageKey } from '@shared/i18n'
import { hubText, type HubKey } from '@shared/catalog/hubView'
import { LOCALES } from '@shared/types'
import { performanceText } from '@shared/performanceText'
import { MetricsAccumulator,type MetricInput } from '@shared/metricsAccounting'
import type { WorkspaceSnapshot } from '@shared/types'
import { liveViews } from './views'
import { flushDiagnostics } from './diagnostics'
import { READ_MARKET_CATALOG } from './extensions/pokeidle/provider'
import { projectCatalog } from './extensions/pokeidle/inventoryMarket'

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
function assert(value: unknown, label: string): asserts value {
  if (!value) throw new Error('E2E: ' + label)
}
/** Real renderer acknowledgment of the exact bundled upgrade fixture, no external services. */
export async function verifyUpgradeNotice(win: BrowserWindow, expected: string, acknowledge = true): Promise<void> {
  const wc = win.webContents
  const run = (js: string) => wc.executeJavaScript(js, true)
  const until = async (fn: () => Promise<unknown>, label: string) => {
    for (let i = 0; i < 100; i++) { if (await fn().catch(() => false)) return; await wait(100) }
    throw Error('Upgrade UI timeout: ' + label)
  }
  await until(() => run('document.querySelector("[data-testid=whats-new-notes]")?.textContent===' + JSON.stringify(expected)), 'bundled release notes')
  if (!acknowledge) return
  const locale = (await run('window.idleproject.getState()') as WorkspaceSnapshot).locale
  const label = t(locale, 'whatsNewContinue')
  await until(() => run('(()=>{const b=[...document.querySelectorAll("[role=dialog] button")].find(e=>e.textContent.trim()===' + JSON.stringify(label) + '&&!e.disabled);if(!b)return false;b.click();return true})()'), 'acknowledge')
  await until(() => run('!document.querySelector("[data-testid=whats-new-notes]") && window.idleproject.getWhatsNew().then(v=>v===null)'), 'closed and acknowledged')
}

export async function verifyUi(win: BrowserWindow, registerCompanion: (id:string,contents:WebContents)=>void, enableLiveCompanion:()=>void, startMetricsScheduler:()=>()=>void): Promise<void> {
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
    await until(()=>run('Boolean(document.querySelector("[data-testid=whats-new-notes]"))'),'bundled release notice fixture')
    assert(await run('document.querySelector("[data-testid=whats-new-notes]").textContent.includes("Isolated release notice fixture.")'),'release notice text')
    await click('whatsNewContinue','[role=dialog]')
    await until(()=>run('!document.querySelector("[data-testid=whats-new-notes]")'),'release notice acknowledged')
    assert(await run('window.idleproject.getWhatsNew().then(v=>v===null)'),'release notice cleared in main')
    await until(()=>run('Boolean(document.querySelector("#games-hub") && !document.querySelector("[role=dialog]"))'),'initial Catalog')
    const openPerformance=async()=>{await until(()=>run('(()=>{const b=document.querySelector("[data-app-page=performance]");if(!b)return false;b.click();return true})()'),'open Performance');await until(()=>run('Boolean(document.querySelector("[data-testid=performance-page]"))'),'Performance mounted')}
    const escapePerformance=async()=>{await run('window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');await until(()=>run('!document.querySelector("[data-testid=performance-page]")'),'Performance Escape')}
    await openPerformance()
    assert((await state()).tabs.length===0,'Performance created a fake game')
    assert(await run('Boolean(document.querySelector("[data-testid=cache-maintenance]"))'),'cache maintenance panel absent')
    assert(await run('document.querySelector("[data-app-page=performance]").getAttribute("aria-current")==="page" && document.querySelectorAll("[data-performance-overview]").length===4'),'Performance navigation and overview')
    await escapePerformance()
    await until(()=>run('Boolean(document.querySelector("#games-hub"))'),'Performance empty return to Catalog')
    await until(()=>run('(()=>{const b=document.querySelector("[data-app-page=mods]");if(!b)return false;b.click();return true})()'),'Mods available with no games')
    await until(()=>run('Boolean(document.querySelector("[data-testid=mods-page]")) && document.querySelector("[data-marketplace-section=installed]")?.getAttribute("aria-pressed")==="true"'),'Mods installed default')
    await clickHub('title','header')
    await until(()=>run('(()=>{const b=document.querySelector("[data-marketplace-open]");if(!b)return false;b.click();return true})()'),'Catalog Marketplace deep link')
    await until(()=>run('Boolean(document.querySelector("[data-testid=mods-page]")) && document.querySelector("[data-marketplace-section=marketplace]")?.getAttribute("aria-pressed")==="true"'),'deep link opens Marketplace without Settings')
    await clickHub('title','header')
    await until(()=>run('document.querySelector("#games-hub").textContent.includes("Fixture Alpha") && document.querySelector("#games-hub").textContent.includes("Fixture Beta")'),'synthetic catalog')
    assert(await run('!document.querySelector("#games-hub").textContent.includes("Fixture Disabled")'),'disabled catalog entry visible')
    await until(()=>run('Boolean(document.querySelector("[aria-label=Parceiros]")) && document.querySelector("[aria-label=Parceiros]").textContent.includes("Fixture Beta") && document.querySelector("[aria-label=Parceiros]").textContent.includes("Patrocinado")'),'explicit partner placement')
    assert(await run('!document.querySelector("[aria-label=Parceiros]").textContent.includes("Fixture Alpha")'),'editorial game in partner placement')
    await until(()=>run('Boolean(document.querySelector(\'[data-game-id="fixture-beta"] [data-cover-theme="rpg"]\'))'),'category-based missing-cover fallback')
    // Exercise actual paint/IntersectionObserver behavior in a visible Xvfb window.
    // The test-only shell was previously hidden, which can suppress compositor updates.
    // Do not force eager loading or mock the observer; still require a decoded rendered cover.
    if(process.platform==='linux' && !win.isVisible()) win.showInactive()
    const verifyCardArtwork=async(id:string)=>{
      const key=JSON.stringify(id)
      const source=await run('window.idleproject.getCatalogImage('+key+')') as string|null
      assert(typeof source==='string' && /^data:image\/(png|jpeg|webp);base64,/.test(source),'artwork IPC '+id)
      assert(await run('(async()=>{const i=new Image();i.src='+JSON.stringify(source)+';await i.decode();return i.naturalWidth>0 && i.naturalHeight>0})()'),'artwork decode '+id)
      const target='[...document.querySelectorAll("#games-hub [data-game-id]")].find(b=>b.dataset.gameId==='+key+')'
      try {
        await until(()=>run('(()=>{const b='+target+';if(!b)return false;const art=b.querySelector("[data-artwork-state]"),r=art?.getBoundingClientRect(),hub=document.querySelector("#games-hub").getBoundingClientRect();if(!r||r.height<=0)return false;if(r.bottom<=hub.top||r.top>=hub.bottom||r.bottom<=0||r.top>=innerHeight){b.scrollIntoView({block:"center",behavior:"instant"});return false}return [...b.querySelectorAll("img")].some(i=>i.complete&&i.naturalWidth>0)})()'),'rendered artwork '+id)
      } catch(error) {
        const diagnostic=await run('(()=>{const b='+target+';const art=b?.querySelector("[data-artwork-state]");const r=art?.getBoundingClientRect();return {visibility:document.visibilityState,artworkState:art?.dataset.artworkState,rect:r?{top:r.top,bottom:r.bottom,height:r.height}:null,viewport:innerHeight,scroll:document.querySelector("#games-hub")?.scrollTop}})()')
        console.error('Artwork verification diagnostic',id,JSON.stringify(diagnostic))
        throw error
      }
    }
    await verifyCardArtwork('fixture-alpha')
    assert(await run('(()=>{const a=document.querySelector("[data-community-link=suggest]"),b=document.querySelector("[data-community-link=partner]");return a?.href==="https://github.com/melloxyz/IdleProject/issues/new?template=game-suggestion.yml" && b?.href==="https://github.com/melloxyz/IdleProject/issues/new?template=partner-request.yml" && a.target==="_blank" && b.target==="_blank" && !!document.querySelector("[data-community-panel] details")})()'),'fixed public community destinations and copy fallback')
    const curated = await run('window.idleproject.getCatalogSnapshot().then(s=>s.catalog.entries.filter(e=>!e.id.startsWith("fixture-") && e.enabled && e.image?.kind==="asset").map(e=>({id:e.id,name:e.name})))') as {id:string;name:string}[]
    for (const game of curated) {
      const key = JSON.stringify(game.id)
      await verifyCardArtwork(game.id)
      await until(()=>run('(()=>{const b=[...document.querySelectorAll("#games-hub [data-game-id]")].find(e=>e.dataset.gameId==='+key+');if(!b)return false;b.click();return true})()'),'open curated details '+game.id)
      await until(()=>run('Boolean(document.querySelector("[data-game-details]") && document.querySelector("[data-game-support]") && document.querySelector("[data-game-info]"))'),'organized details '+game.id)
      await until(()=>run('Boolean(document.querySelector("[data-game-details] img")?.naturalWidth>0)'),'detail cover '+game.id)
      assert(await run('document.activeElement?.hasAttribute("data-game-title") && document.querySelector("#games-hub").scrollTop===0'),'details focus and scroll reset '+game.id)
      const entry=await run('window.idleproject.getCatalogSnapshot().then(s=>s.catalog.entries.find(e=>e.id==='+JSON.stringify(game.id)+'))') as {canonicalUrl:string;referral?:{url:string}}
      assert(await run('document.querySelector("[data-primary-game-link]").textContent.includes('+JSON.stringify(hubText((await state()).locale,entry.referral?'supportAction':'visit'))+')'),'primary CTA '+game.id)
      assert(await run('document.querySelector("[data-primary-game-link]").tagName==="BUTTON" && Boolean(document.querySelector("[data-official-game-link]"))==='+Boolean(entry.referral)+' && !document.querySelector("#games-hub a")'),'internal launch controls '+game.id)
      for (const mode of entry.referral?['primary','official']:['primary']) {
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
    let companionFixtureCount=0
    const captureSession=(ses:Session) => {
      const level=++companionFixtureCount
      ses.protocol.handle('https', async req=>{
        if(req.url==='https://pokeidle.io/assets/new-stone.png')return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGNUXBv1n4GBgYGJAQoAIG8CK4ToisMAAAAASUVORK5CYII=','base64'),{headers:{'content-type':'image/png'}})
        if(req.url==='https://pokeidle.io/assets/delayed-item.png'){await wait(250);return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK1sAAAAASUVORK5CYII=','base64'),{headers:{'content-type':'image/png'}})}
        if(req.url==='https://pokeidle.io/assets/fixture-item.png')return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK1sAAAAASUVORK5CYII=','base64'),{headers:{'content-type':'image/png'}})
        if(req.url==='https://pokeidle.io/app')return new Response('<!doctype html><html class="'+(level%2===0?'modo-economia':'')+'"><body data-initial-active="'+(level%2===0)+'" data-clicks="0"><div id="tr-level">'+level+'</div><div id="tr-gold">1234</div><div id="tr-xp-txt">100 / 250 xp</div><div id="eco-placar"><span class="eco-luz" data-estado="cacando">●</span><b class="eco-tempo">1:30:00</b>'+[['xpTreinador',String(level*1000),'900/h'],['xpPokemon','2500','1500/h'],['lucro','-123','-82/h'],['abates','90','60/h'],['capturas','0','0,0/h']].map(([id,total,rate])=>'<div data-kpi="'+id+'"><b class="eco-kpi-v">'+total+'</b><span class="eco-kpi-h">'+rate+'</span></div>').join('')+'</div><button id="hunt-eco">Economy</button><button id="eco-sair">Scene</button><script>document.querySelector("#hunt-eco").onclick=()=>{document.documentElement.classList.add("modo-economia");document.body.dataset.clicks=String(Number(document.body.dataset.clicks)+1)};document.querySelector("#eco-sair").onclick=()=>document.documentElement.classList.remove("modo-economia")</script></body></html>',{headers:{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; img-src 'self'"}})
        if(req.url!==fixtureUrl && req.url!==fixtureUrl+'?ref=fixture') return new Response('blocked',{status:403})
        visits.push(req.url)
        return new Response('<!doctype html><title>Catalog launch fixture</title><p>Isolated game</p>',{headers:{'content-type':'text/html; charset=utf-8'}})
      })
    }
    app.on('session-created',captureSession)
    try {
      const confirmLaunch=async (mode:'primary'|'official',name:string,url:string,duplicateName?:string) => {
        await run('document.querySelector("[data-'+mode+'-game-link]").click()')
        await until(()=>run('document.querySelector("[data-launch-url]")?.textContent==='+JSON.stringify(url)),'launch confirmation destination')
        if(duplicateName) {
          await until(()=>run('(()=>{const e=document.querySelector("[data-launch-tab]");if(!e)return false;e.value="@new";e.dispatchEvent(new Event("change",{bubbles:true}));return true})()'),'explicit new tab choice')
          await fill(1,duplicateName)
        }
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
      const revisit=async()=>{
        await click('newTab','header')
        await until(()=>run('Boolean(document.querySelector("#games-hub"))'),'Hub for existing game')
        await until(()=>run('(()=>{const b=document.querySelector(\'[data-game-id="fixture-alpha"]\');if(!b)return false;b.click();return true})()'),'existing game details')
      }
      const openExisting=async(accountId?:string)=>{
        await until(()=>run('(()=>{const b=document.querySelector("[data-existing-game-link]");if(!b)return false;b.click();return true})()'),'open existing dialog')
        await until(()=>run('Boolean(document.querySelector("[data-existing-tab]") && document.querySelector("[data-existing-account]"))'),'existing account choices')
        if(accountId) await run('(()=>{const e=document.querySelector("[data-existing-account]");e.value='+JSON.stringify(accountId)+';e.dispatchEvent(new Event("change",{bubbles:true}))})()')
        const label=hubText((await state()).locale,'workspaceOpen')
        await until(()=>run('(()=>{const b=[...document.querySelectorAll("[role=dialog] button")].find(b=>!b.disabled&&b.textContent.trim()==='+JSON.stringify(label)+');if(!b)return false;b.click();return true})()'),'confirm existing selection')
        await until(()=>run('!document.querySelector("#games-hub") && !document.querySelector("[role=dialog]")'),'existing game stage')
      }
      await revisit()
      await openExisting(b.id)
      assert((await state()).tabs.length===1 && Object.keys((await state()).accounts).length===2,'existing open created extra account')
      assert((await state()).tabs[0].activeAccountId===b.id && liveViews().get(b.id)?.view.webContents===second,'running account replaced')
      await run('window.idleproject.dispatch('+JSON.stringify({type:'account/setStatus',id:b.id,status:'closed'})+')')
      await until(async()=>!liveViews().has(b.id),'closed existing account')
      await run('window.idleproject.dispatch('+JSON.stringify({type:'tab/close',id:a.tabId})+')')
      await until(()=>run('Boolean(document.querySelector("#games-hub"))'),'archived catalog tab Hub')
      await until(()=>run('(()=>{const b=document.querySelector(\'[data-game-id="fixture-alpha"]\');if(!b)return false;b.click();return true})()'),'archived game details')
      await openExisting()
      assert(!(await state()).tabs[0].archived && (await state()).accounts[b.id].status==='closed','open tab started account implicitly')
      await revisit()
      await openExisting(b.id)
      await until(async()=>liveViews().get(b.id)?.view.webContents.getURL()===fixtureUrl && !liveViews().get(b.id)?.view.webContents.isLoadingMainFrame(),'reopen existing closed account')
      assert(Object.keys((await state()).accounts).length===2,'reopen created account')
      await revisit()
      const c=await confirmLaunch('official','Duplicate player',fixtureUrl,'Separate fixture')
      assert(c.tabId!==a.tabId && (await state()).tabs.some(t=>t.id===c.tabId && t.name==='Separate fixture'),'explicit duplicate tab missing')
      assert((await state()).tabs.length===2 && Object.keys((await state()).accounts).length===3,'duplicate launch count')
      assert(await liveViews().get(c.id)!.view.webContents.executeJavaScript('localStorage.getItem("catalog-account")')===null,'duplicate partition leaked')
      assert(await liveViews().get(a.id)!.view.webContents.executeJavaScript('localStorage.getItem("catalog-account")')==='first','duplicate changed original partition')
      assert(visits.filter(u=>u===fixtureUrl+'?ref=fixture').length===1,'existing open or duplicate reapplied referral')
      // Actual shell IPC and UI, with only OS dialog responses stubbed.
      const packageFile=join(app.getPath('userData'),'e2e-extension.idleext')
      const makePackage=async(version:string)=>{
        const panel=Buffer.from(JSON.stringify({title:'Synthetic extension',text:'<script>not executable</script>'}))
        const manifest={schemaVersion:1,id:'fixture.reader',version,engine:'>=0.4.0 <1.0.0',name:{en:'Fixture reader'},description:{en:'Synthetic local package'},scope:{kind:'game',origins:['https://example.com']},permissions:['panel.render','game.state.read'],files:[{path:'panel.json',size:panel.length,sha256:createHash('sha256').update(panel).digest('hex')}]}
        await writeFile(packageFile,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(manifest)).toString('base64')},{path:'panel.json',base64:panel.toString('base64')}]}))
      }
      await makePackage('1.0.0')
      await click('settings','header')
      await until(()=>run('Boolean(document.querySelector("[role=dialog]"))'),'settings opened')
      assert(await run('!document.querySelector("[role=dialog] [data-testid=extension-center], [role=dialog] [id=extensions]") && ![...document.querySelectorAll("[role=dialog] [role=tab]")].some(e=>e.textContent.trim()==="Mods")'),'duplicate Mods management in Settings')
      await click('save','[role=dialog]')
      const originalView=liveViews().get(c.id)!.view
      await until(()=>run('(()=>{const b=document.querySelector("[data-app-page=mods]");if(!b)return false;b.click();return true})()'),'open dedicated Mods page')
      await until(async()=>!originalView.getVisible()&&await run('Boolean(document.querySelector("[data-testid=mods-page]"))'),'Mods hides native view')
      assert(await run('document.querySelectorAll("[data-testid=extension-center]").length===1 && !document.querySelector("[role=dialog]") && document.querySelector("[data-app-page=mods]").getAttribute("aria-current")==="page"'),'single dedicated Mods center')
      const extClick=async(key:Parameters<typeof extensionText>[1])=>{
        const label=extensionText((await state()).locale,key)
        await until(()=>run('(()=>{const b=[...document.querySelectorAll("[data-testid=extension-center] button")].find(e=>!e.disabled&&e.getAttribute("aria-disabled")!=="true"&&e.textContent.trim()==='+JSON.stringify(label)+');if(!b)return false;b.click();return true})()'),'extension '+key)
      }
      await until(()=>run('Boolean(document.querySelector("[data-testid=extension-center]"))'),'extension center')
      await until(()=>run('(()=>{const b=document.querySelector("[data-marketplace-section=marketplace]");if(!b)return false;b.click();return true})()'),'open Marketplace section')
      await until(()=>run('Boolean(document.querySelector("[data-marketplace-status=unconfigured]"))'),'Marketplace production disabled state')
      await until(()=>run('(()=>{const b=document.querySelector("[data-marketplace-section=updates]");if(!b)return false;b.click();return true})()'),'open Marketplace updates')
      await until(()=>run('Boolean(document.querySelector("[data-testid=marketplace-panel]"))'),'Marketplace updates mounted')
      await until(()=>run('(()=>{const b=document.querySelector("[data-marketplace-section=developer]");if(!b)return false;b.click();return true})()'),'open Marketplace developer resources')
      await until(()=>run('document.querySelector("[data-testid=marketplace-panel]")?.textContent.includes("melloxyz/IdleProject-Marketplace")'),'Marketplace developer contract')
      await until(()=>run('(()=>{const b=document.querySelector("[data-marketplace-section=installed]");if(!b)return false;b.click();return true})()'),'return to installed extensions')
      dialog.showOpenDialog=async()=>({canceled:false,filePaths:[packageFile]})
      dialog.showMessageBox=async()=>({response:0,checkboxChecked:false})
      await extClick('install')
      await until(()=>run('document.querySelector("[data-testid=extension-center]")?.getAttribute("aria-busy")==="false" && window.idleproject.extensionCommand({kind:"list"}).then(s=>s.entries.length===0)'),'cancelled extension install')
      dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})
      await extClick('install')
      await until(()=>run('document.querySelector("[data-testid=extension-center]").textContent.includes("Fixture reader")'),'installed extension rendered')
      await until(()=>run('(()=>{const e=document.querySelector("[data-testid=extension-center] select");if(!e)return false;e.value='+JSON.stringify(a.id)+';e.dispatchEvent(new Event("change",{bubbles:true}));return true})()'),'select extension account')
      await extClick('enable')
      await until(()=>run('document.querySelector("[data-testid=extension-center]").textContent.includes("<script>not executable</script>")'),'static panel displayed as text')
      assert(await run('!document.querySelector("[data-testid=extension-center] script")'),'panel executed as HTML')
      assert(await run('window.idleproject.extensionCommand({kind:"list"}).then(s=>s.entries[0].accounts.filter(a=>a.enabled).length===1)'),'extension consent isolation')
      await run('window.idleproject.dispatch('+JSON.stringify({type:'account/setStatus',id:a.id,status:'closed'})+')')
      await until(()=>run('window.idleproject.extensionCommand({kind:"list"}).then(s=>!s.entries[0].accounts.find(a=>a.id==='+JSON.stringify(a.id)+').live && s.entries[0].panel===null)'),'closed account panel ineligible')
      await until(()=>run('!document.querySelector("[data-testid=extension-center]").textContent.includes("<script>not executable</script>")'),'closed account panel hidden')
      await run('window.idleproject.dispatch('+JSON.stringify({type:'account/setStatus',id:a.id,status:'running'})+')')
      await until(()=>run('document.querySelector("[data-testid=extension-center]").textContent.includes("<script>not executable</script>")'),'restarted account panel restored')
      await makePackage('1.1.0')
      await extClick('install')
      await until(()=>run('document.querySelector("[data-testid=extension-center]").textContent.includes("1.1.0")'),'extension updated')
      assert(await run('window.idleproject.extensionCommand({kind:"list"}).then(s=>!s.entries[0].accounts.some(a=>a.enabled)&&s.entries[0].panel===null)'),'extension update retained consent')
      await extClick('enable')
      await until(()=>run('document.querySelector("[data-testid=extension-center]").textContent.includes("<script>not executable</script>")'),'updated panel enabled')
      await extClick('disable')
      await until(()=>run('window.idleproject.extensionCommand({kind:"list"}).then(s=>!s.entries[0].accounts.some(a=>a.enabled))'),'explicit panel disable')
      await extClick('enable')
      await until(()=>run('document.querySelector("[data-testid=extension-center]").textContent.includes("<script>not executable</script>")'),'panel reenabled')
      const disk=JSON.parse(await readFile(join(app.getPath('userData'),'extensions.registry.json'),'utf8'))
      assert(JSON.stringify(JSON.parse(disk.payload)[0].consents[0].permissions)==='["panel.render"]','unimplemented permissions granted')
      await run('window.idleproject.clearSession('+JSON.stringify(a.id)+')')
      await until(()=>run('window.idleproject.extensionCommand({kind:"list"}).then(s=>!s.entries[0].accounts.some(a=>a.enabled))'),'clear session revoked panel consent')
      // Session clearing starts a native reload; wait for its generation and UI refresh
      // before clicking a mutation control that can be replaced during reconciliation.
      await until(async()=>Boolean(liveViews().get(a.id)&&!liveViews().get(a.id)!.view.webContents.isLoadingMainFrame() && await run('window.idleproject.extensionCommand({kind:"list"}).then(s=>s.entries[0].accounts.find(a=>a.id==='+JSON.stringify(a.id)+')?.live===true)')),'session reload settled')
      await until(()=>run('(()=>{const c=document.querySelector("[data-testid=extension-center]");return c?.getAttribute("aria-busy")==="false"&&c.textContent.includes("Fixture reader")&&!c.textContent.includes("<script>not executable</script>")})()'),'extension center settled after reload')
      await extClick('remove')
      await until(()=>run('window.idleproject.extensionCommand({kind:"list"}).then(s=>s.entries.length===0)'),'extension removed')
      for(const locale of LOCALES){
        await run('window.idleproject.dispatch('+JSON.stringify({type:'prefs/locale',locale})+')')
        await until(()=>run('document.querySelector("[data-testid=extension-center] h3")?.textContent==='+JSON.stringify(extensionText(locale,'title'))),'extension locale '+locale)
      }
      await run('window.idleproject.dispatch({type:"prefs/locale",locale:"pt"})')
      await clickHub('return','header')
      await until(async()=>originalView.getVisible()&&liveViews().get(c.id)?.view===originalView&&await run('!document.querySelector("[data-testid=mods-page]")'),'Mods returns to same native view')
      assert((await state()).accounts[c.id].status==='running','Mods changed account status')
      dialog.showOpenDialog=originalOpen;dialog.showMessageBox=originalMessage
      console.log('Verified EE5 native extension center: cancelled install, local package install, per-account consent, plain-text panel, update revocation, removal, four locales')
      await run('window.idleproject.dispatch('+JSON.stringify({type:'tab/delete',id:c.tabId,wipeAccounts:true})+')')
      await until(async()=>!liveViews().has(c.id),'cleanup duplicate fixture')
      await run('window.idleproject.dispatch('+JSON.stringify({type:'tab/delete',id:a.tabId,wipeAccounts:true})+')')
      await until(async()=>!(await state()).tabs.length && !liveViews().has(a.id) && !liveViews().has(b.id),'cleanup launch fixtures')
      // Native Companion proof: two intercepted game-like WebContentsViews, not live accounts.
      const pcUrl='https://pokeidle.io/app'
      const pc=await run('window.idleproject.dispatch({type:"tab/create",name:"Companion fixture",baseUrl:"https://pokeidle.io/app"})') as WorkspaceSnapshot
      const pcTab=pc.activeTabId!
      const createCompanion=async(name:string)=>{
        const next=await run('window.idleproject.dispatch('+JSON.stringify({type:'account/create',tabId:pcTab,name})+')') as WorkspaceSnapshot
        const account=Object.values(next.accounts).find(a=>a.name===name)!
        await run('window.idleproject.dispatch('+JSON.stringify({type:'account/setStatus',id:account.id,status:'running'})+')')
        await until(async()=>liveViews().get(account.id)?.view.webContents.getURL()===pcUrl&&!liveViews().get(account.id)?.view.webContents.isLoadingMainFrame(),'Companion fixture loaded')
        const contents=liveViews().get(account.id)!.view.webContents
        registerCompanion(account.id,contents)
        return account
      }
      const pcA=await createCompanion('Companion A'),pcB=await createCompanion('Companion B')
      for(const account of [pcA,pcB]){
        const contents=liveViews().get(account.id)!.view.webContents
        await until(()=>contents.executeJavaScript('document.documentElement.classList.contains("modo-economia") && Number(document.body.dataset.clicks)===(document.body.dataset.initialActive==="true"?0:1)'),'default economy once per account')
      }
      const economyCheck=liveViews().get(pcA.id)!.view.webContents
      await economyCheck.executeJavaScript('document.querySelector("#eco-sair").click()')
      await wait(2300)
      assert(await economyCheck.executeJavaScript('!document.documentElement.classList.contains("modo-economia")'),'manual scene override was forced back to economy')
      console.log('Verified economy default independently for inactive and already-active synthetic accounts; manual scene override respected')
      await economyCheck.executeJavaScript('document.querySelector("#hunt-eco").click()')
      assert(!(await run('!!document.querySelector("button[aria-label=\\"PokeIdle Companion\\"]")')),'Companion available without installed package')
      const dashboardBytes=Buffer.from(JSON.stringify({version:1,provider:'pokeidle.hunt.v1',metrics:['trainer','pokemon','profit','kills','captures'],intervals:[1000,5000],defaultInterval:5000}))
      const pcManifest={schemaVersion:1,id:'idleproject.pokeidle',version:'0.1.0',engine:'>=0.4.13 <1.0.0',name:{en:'PokeIdle Companion'},description:{en:'Verification only'},scope:{kind:'game',origins:['https://pokeidle.io']},permissions:['panel.render','game.state.read'],files:[{path:'dashboard.json',size:dashboardBytes.length,sha256:createHash('sha256').update(dashboardBytes).digest('hex')}]}
      await writeFile(packageFile,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(pcManifest)).toString('base64')},{path:'dashboard.json',base64:dashboardBytes.toString('base64')}]}))
      dialog.showOpenDialog=async()=>({canceled:false,filePaths:[packageFile]})
      dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})
      assert(await run('window.idleproject.extensionCommand({kind:"pick"}).then(s=>s.status==="ok")'),'Companion package install')
      const pcClick=async(action:string)=>until(()=>run('(()=>{const e=document.querySelector("[data-companion-action='+action+']");if(!e||e.disabled)return false;e.click();return true})()'),'Companion '+action)
      const openCompanion=async(name:string)=>until(()=>run('(()=>{const b=[...document.querySelectorAll("button[aria-label=\\"PokeIdle Companion\\"]")].find(b=>b.parentElement.parentElement.textContent.includes('+JSON.stringify(name)+'));if(!b)return false;b.click();return true})()'),'Companion open '+name)
      const panelAccount=(id:string)=>run('document.querySelector("[data-testid=companion-panel]")?.dataset.account==='+JSON.stringify(id))
      const value=(key:string)=>run('document.querySelector("[data-companion-value='+key+']")?.textContent')
      await openCompanion('Companion A')
      await until(()=>panelAccount(pcA.id),'Companion selected account')
      await until(async()=>!liveViews().get(pcA.id)?.visible&&liveViews().get(pcB.id)?.visible,'Companion directly replaces only selected account')
      assert(await run('!!document.querySelector("[data-companion-action=return]") && !document.querySelector("[data-companion-action=pin]")'),'Companion opens directly in full-account mode without floating controls')
      await until(()=>run('!!document.querySelector("[data-companion-action=enable]")'),'Companion locked')
      dialog.showMessageBox=async()=>({response:0,checkboxChecked:false})
      await pcClick('enable')
      await until(()=>run('document.querySelector("[data-testid=companion-panel]")?.getAttribute("aria-busy")==="false" && !!document.querySelector("[data-companion-action=enable]")'),'Companion consent cancelled')
      dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})
      await pcClick('enable')
      await until(()=>run('!!document.querySelector("[data-companion-action=read]")'),'Companion consent confirmed')
      await pcClick('read')
      await until(async()=>await value('xp')==='100 / 250','Companion HUD read')
      const firstLevel=await value('level')
      const huntValue=(key:string)=>run('document.querySelector("[data-hunt-value='+key+']")?.textContent')
      const huntRate=(key:string)=>run('document.querySelector("[data-hunt-rate='+key+']")?.textContent')
      const huntStatus=()=>run('document.querySelector("[data-testid=hunt-analyzer]")?.dataset.huntStatus')
      await until(async()=>await huntStatus()==='ready'&&await huntValue('profit')==='-123'&&await huntValue('captures')==='0'&&await huntRate('kills')==='60/h'&&await huntValue('elapsed')==='01:30:00','Hunt totals and rates')
      const firstTrainer=await huntValue('trainer')
      await economyCheck.executeJavaScript('document.querySelector(".eco-luz").setAttribute("data-estado","caindo")')
      await wait(1100);await pcClick('read')
      await until(async()=>await huntStatus()==='stale'&&await huntValue('trainer')==='—','Hunt disconnected data discarded')
      await economyCheck.executeJavaScript('document.querySelector(".eco-luz").setAttribute("data-estado","cacando")')
      await wait(1100);await pcClick('read')
      await until(async()=>await huntStatus()==='ready'&&await huntValue('trainer')===firstTrainer,'Hunt reconnect fresh sample')
      await until(async()=>!liveViews().get(pcA.id)?.visible&&liveViews().get(pcB.id)?.visible,'Companion full view remains isolated')
      const expected=liveViews().get(pcA.id)!.lastBounds!
      await until(async()=>{const panelRect=await run('(()=>{const e=document.querySelector("[data-testid=companion-panel]");if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()') as {x:number;y:number;width:number;height:number}|null;return panelRect&&(['x','y','width','height'] as const).every(key=>Math.abs(panelRect[key]-expected[key])<=1)},'Companion full view exact bounds')
      for(const locale of LOCALES){
        await run('window.idleproject.dispatch('+JSON.stringify({type:'prefs/locale',locale})+')')
        await until(()=>run('document.querySelector("[data-companion-action=read]")?.textContent.trim()==='+JSON.stringify(companionText(locale,'refresh'))),'Companion locale '+locale)
      }
      await run('window.idleproject.dispatch({type:"prefs/theme",theme:"light"})')
      await until(()=>run('document.documentElement.classList.contains("light")'),'Companion light theme')
      await run('window.idleproject.dispatch({type:"prefs/theme",theme:"dark"})')
      await run('window.idleproject.dispatch({type:"prefs/locale",locale:"pt"})')
      await pcClick('return')
      await until(async()=>liveViews().get(pcA.id)?.visible&&liveViews().get(pcB.id)?.visible&&await run('!document.querySelector("[data-testid=companion-panel]")'),'Companion returns to unchanged game view')
      await openCompanion('Companion B')
      await until(()=>panelAccount(pcB.id),'Companion switched account')
      await until(()=>run('!!document.querySelector("[data-companion-action=enable]")'),'Companion second account locked')
      assert(await value('level')==='—','Companion data leaked between accounts')
      await pcClick('enable')
      await until(()=>run('!!document.querySelector("[data-companion-action=read]")'),'Companion second consent')
      await pcClick('read')
      await until(async()=>await value('xp')==='100 / 250','Companion second HUD')
      assert(await value('level')!==firstLevel,'Companion same account data returned')
      assert(await huntValue('trainer')!==firstTrainer,'Hunt same account data returned')
      const secondContents=liveViews().get(pcB.id)!.view.webContents
      await secondContents.executeJavaScript('document.querySelector(\'[data-kpi="xpPokemon"] .eco-kpi-v\').textContent="invalid"')
      await wait(1100);await pcClick('read')
      await until(async()=>await huntStatus()==='partial'&&await huntValue('pokemon')==='—','Hunt malformed field unavailable')
      await pcClick('disable')
      await until(()=>run('!!document.querySelector("[data-companion-action=enable]")'),'Companion revoked')
      assert(await value('level')==='—','Companion stale revoked data')
      assert(await huntValue('trainer')==='—','Hunt stale revoked data')
      console.log('Verified PC3 Hunt totals/rates, signed profit, zero captures, distinct account data, disconnected/reconnect and malformed/revoked data')
      await run('window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}))')
      await until(()=>run('!document.querySelector("[data-testid=companion-panel]")'),'Companion Escape')
      await openCompanion('Companion A')
      await until(()=>panelAccount(pcA.id),'Companion reopened')
      await run('window.idleproject.dispatch('+JSON.stringify({type:'account/setStatus',id:pcA.id,status:'closed'})+')')
      await until(()=>run('!document.querySelector("[data-testid=companion-panel]")'),'Companion close on stop')
      // Switch the guarded verification router to the production built-in controller.
      // Both views remain intercepted synthetic sessions, no real game traffic.
      enableLiveCompanion()
      if(!win.isVisible())win.showInactive()
      const liveCommand=(kind:string,id=pcB.id)=>run('window.idleproject.companionCommand('+JSON.stringify({kind,accountId:id})+')')
      assert(!(await liveCommand('read') as {authorized:boolean}).authorized,'live read without open panel')
      await openCompanion('Companion B')
      await until(()=>run('!!document.querySelector("[data-companion-action=enable]")'),'live consent required')
      assert(!(await run('!!document.querySelector("[data-testid=inventory-market]")')),'v1 package must not expose PC4 panel')
      await pcClick('demo')
      await until(()=>run('document.querySelector("[data-testid=hunt-analyzer]")?.dataset.demo==="true"'),'live sample explicitly labeled')
      dialog.showMessageBox=async()=>({response:0,checkboxChecked:false})
      await pcClick('enable')
      await until(()=>run('!!document.querySelector("[data-companion-action=enable]")'),'live cancellation')
      assert(!(await liveCommand('read') as {authorized:boolean}).authorized,'cancelled live consent allowed read')
      dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})
      await pcClick('enable')
      await until(async()=>await huntValue('profit')==='-123'&&await run('!!document.querySelector("[data-companion-action=pause]")'),'first automatic live sample')
      assert(!(await liveCommand('read',pcA.id) as {authorized:boolean}).authorized,'live read other account')
      await secondContents.executeJavaScript('document.querySelector(\'[data-kpi="lucro"] .eco-kpi-v\').textContent="987"')
      await until(async()=>await huntValue('profit')==='987','automatic refresh observes fixture change')
      assert(await run('document.querySelector("[data-companion-action=interval]")?.value==="5000"'),'default 5-second refresh')
      await run('(()=>{const s=document.querySelector("[data-companion-action=interval]");s.value="1000";s.dispatchEvent(new Event("change",{bubbles:true}))})()')
      await until(()=>run('document.querySelector("[data-companion-action=interval]")?.value==="1000"&&!document.querySelector("[data-companion-action=interval]").disabled'),'fast interval saved')
      await secondContents.executeJavaScript('document.querySelector(\'[data-kpi="lucro"] .eco-kpi-v\').textContent="986"')
      const fastStart=performance.now()
      await until(async()=>await huntValue('profit')==='986','fast refresh observes change')
      assert(performance.now()-fastStart<3500,'fast refresh did not accelerate')
      await pcClick('pause')
      await secondContents.executeJavaScript('document.querySelector(\'[data-kpi="lucro"] .eco-kpi-v\').textContent="654"')
      await wait(5400)
      assert(await huntValue('profit')==='986','paused automatic refresh still reading')
      await pcClick('read')
      // Only collect synthetic fixture state when a verification assertion fails.
      const waitForHunt=async(expected:string,label:string,confirmations?:()=>number)=>{
        try{await until(async()=>await huntValue('profit')===expected,label)}
        catch(error){
          const panel=await run('(()=>{const p=document.querySelector("[data-testid=companion-panel]");return {busy:p?.getAttribute("aria-busy"),status:p?.querySelector("footer [role=status]")?.textContent,actions:[...p?.querySelectorAll("[data-companion-action]")??[]].map(e=>({kind:e.dataset.companionAction,disabled:e.disabled,ariaDisabled:e.getAttribute("aria-disabled")})),profit:p?.querySelector("[data-hunt-value=profit]")?.textContent,visibility:document.visibilityState}})()')
          const fixture=secondContents.isDestroyed()?{destroyed:true}:{loading:secondContents.isLoadingMainFrame(),crashed:secondContents.isCrashed(),visible:liveViews().get(pcB.id)?.visible,windowVisible:win.isVisible(),...(secondContents.isCrashed()?{}:await secondContents.executeJavaScript('({economy:document.documentElement.classList.contains("modo-economia"),profit:document.querySelector("[data-kpi=lucro] .eco-kpi-v")?.textContent})').catch(()=>({fixtureReadFailed:true})))}
          console.error('Synthetic Companion readiness',JSON.stringify({label,panel,fixture,confirmations:confirmations?.()}))
          throw error
        }
      }

      await waitForHunt('654','manual refresh while paused')
      await pcClick('return')
      await until(()=>run('!document.querySelector("[data-testid=companion-panel]")'),'live panel closed')
      assert(!(await liveCommand('read') as {authorized:boolean}).authorized,'live grant survived panel close')
      await openCompanion('Companion B')
      await until(async()=>await huntValue('profit')==='654'&&await run('!!document.querySelector("[data-companion-action=pause]")'),'live reopening resumes without confirmation or manual refresh')
      assert(await run('document.querySelector("[data-companion-action=interval]")?.value==="1000"'),'fast preference survived reopening')
      await secondContents.executeJavaScript('document.querySelector(\'[data-kpi="lucro"] .eco-kpi-v\').textContent="321"')
      await until(async()=>await huntValue('profit')==='321','reopened automatic refresh observes change')
      await secondContents.reload()
      await until(async()=>await huntValue('profit')==='-123','navigation resumes with fresh bound sample')
      await pcClick('disable')
      await until(()=>run('!!document.querySelector("[data-companion-action=enable]")'),'saved consent revoked')
      await pcClick('return')
      await openCompanion('Companion B')
      await until(()=>run('!!document.querySelector("[data-companion-action=enable]")'),'revocation survives reopening')
      let reenableConfirmations=0
      const reenableDialog=dialog.showMessageBox
      try{
        dialog.showMessageBox=async()=>{reenableConfirmations++;return {response:1,checkboxChecked:false}}
        await pcClick('enable')
        await waitForHunt('-123','re-enable before package update',()=>reenableConfirmations)
      }finally{dialog.showMessageBox=reenableDialog}
      await pcClick('return')
      const reordered=Buffer.from(JSON.stringify({version:3,provider:'pokeidle.capture.v3',sections:['inventory','market'],metrics:['profit','captures','trainer','pokemon','kills'],intervals:[1000,5000],defaultInterval:5000}))
      const nextManifest={...pcManifest,version:'0.2.1',engine:'>=0.4.14 <1.0.0',files:[{path:'dashboard.json',size:reordered.length,sha256:createHash('sha256').update(reordered).digest('hex')}]}
      await writeFile(packageFile,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(nextManifest)).toString('base64')},{path:'dashboard.json',base64:reordered.toString('base64')}]}))
      assert(await run('window.idleproject.extensionCommand({kind:"pick"}).then(s=>s.status==="ok")'),'dynamic package update')
      await openCompanion('Companion B')
      await until(()=>run('document.querySelector("[data-testid=companion-panel] h2")?.textContent.includes("0.2.1")&&!!document.querySelector("[data-companion-action=enable]")'),'package update requires new permission')
      assert(await run('[...document.querySelectorAll("[data-hunt-value]")].map(e=>e.dataset.huntValue).join(",")==="elapsed,profit,captures,trainer,pokemon,kills"'),'package controls card order')
      // Synthetic visible UI shapes, never a live game request or account.
      const markup='<div id="bolsa-corpo"><div class="bolsa-grade"><div class="bolsa-card" data-chave="i1"><div class="mk-ico"><img src="/assets/fixture-item.png" width="16" height="16"></div><div class="mk-nome">Fixture potion</div><div class="bolsa-qtd"><b>25</b></div></div><div class="bolsa-card" data-chave="b1"><div class="mk-nome">Fixture ball</div><div class="bolsa-qtd"><b>0</b></div></div><div class="bolsa-card bolsa-card-cx" data-chave="i2"><div class="mk-nome">Excluded collectible</div><div class="bolsa-qtd"><b>9</b></div></div></div></div><div id="cm-hist-corpo"><div class="cm-hist-lista global"><div class="cm-hist-linha"><span class="cm-hist-item">Fixture potion x 3</span><span class="cm-hist-nick">PRIVATE_SELLER</span><span class="cm-hist-valor"><span class="cm-preco"><span class="mk-moeda"><img alt="ouro" width="14" height="14">1200</span></span></span></div><div class="cm-hist-linha"><span class="cm-hist-item">Excluded gem</span><span class="cm-hist-valor"><span class="cm-preco orb">40</span></span></div><div class="cm-hist-linha"><span class="cm-hist-item"><span class="cm-hist-orb">Excluded transfer</span></span><span class="cm-hist-valor"><span class="cm-preco"><span class="mk-moeda"><img alt="ouro" width="14" height="14">20</span></span></span></div></div></div>'
      await secondContents.executeJavaScript('document.body.insertAdjacentHTML("beforeend",'+JSON.stringify(markup)+')')
      await pcClick('enable')
      await until(()=>run('document.querySelector("[data-testid=inventory-slice]")?.dataset.status==="partial"&&document.querySelector("[data-testid=market-slice]")?.dataset.status==="partial"'),'PC4 visible inventory and gold history')
      assert(await run('document.querySelector("[data-testid=inventory-slice] tbody")?.textContent.includes("Fixture potion25")&&document.querySelector("[data-testid=inventory-slice] tbody")?.textContent.includes("Fixture ball0")'),'PC4 item quantities and known zero')
      assert(await run('document.querySelector("[data-testid=market-slice] tbody")?.textContent.includes("Fixture potion x 3")&&document.querySelectorAll("[data-testid=market-slice] tbody tr").length===1&&!document.querySelector("[data-testid=inventory-market]").textContent.includes("PRIVATE_SELLER")'),'PC4 gold-only rows exclude identities and gems')
      await until(()=>run('!!document.querySelector("[data-testid=inventory-slice] img[data-testid=item-sprite]")?.naturalWidth'),'PC4 actual loaded item sprite')
      await secondContents.executeJavaScript('document.querySelector(".bolsa-grade").innerHTML="<div class=aviso-modal>Empty fixture</div>";document.querySelector("#cm-hist-corpo").hidden=true')
      await until(()=>run('document.querySelector("[data-testid=inventory-slice]")?.dataset.status==="empty"&&document.querySelector("[data-testid=market-slice]")?.dataset.status==="unavailable"'),'PC4 empty and hidden states')
      await secondContents.executeJavaScript('document.querySelector("#bolsa-corpo").hidden=true')
      await until(()=>run('document.querySelector("[data-testid=inventory-slice]")?.dataset.status==="unavailable"'),'PC4 hidden inventory cleared')
      console.log('Verified PC4 provider v2: explicit new consent, bounded visible items and gold history, no identities/gems/transfers, known zero, empty and hidden states')
      await pcClick('return')
      await until(async()=>liveViews().get(pcB.id)?.visible===true,'native view visible before capture')
      const offer='<div class="cmi-painel"><div class="cmp-tit"><b>Fixture offer</b></div><div class="cmp-ico"><img src="/assets/fixture-item.png" width="16" height="16"></div><div class="cmp-switch" data-moeda="gold">Gold</div><div class="cmv-linha"><span class="cmv-quem">PRIVATE_SELLER</span><span class="cmv-preco"><span class="cm-preco"><span class="mk-moeda"><img alt="ouro" width="14" height="14">77</span></span></span></div></div>'
      await secondContents.executeJavaScript('document.body.insertAdjacentHTML("beforeend",'+JSON.stringify(offer)+');document.querySelector("#bolsa-corpo").hidden=false;document.querySelector(".bolsa-grade").innerHTML='+JSON.stringify('<div class="bolsa-card" data-chave="i9"><div class="mk-ico"><img src="/assets/fixture-item.png" width="16" height="16"></div><div class="mk-nome">Capture fixture</div><div class="bolsa-qtd"><b>52</b></div></div>'))
      await until(()=>secondContents.executeJavaScript('document.querySelector(".bolsa-grade img").complete&&document.querySelector(".bolsa-grade img").naturalWidth>0'),'capture sprite decoded')
      await wait(1100)
      const captureResult=await liveCommand('capture') as {authorized:boolean;hud?:{inventory?:{rows:{quantity:number;sprite?:string}[]};market?:{rows:{gold:number;unit?:boolean}[]}}}
      console.log('V3 capture diagnostic '+JSON.stringify({authorized:captureResult.authorized,quantity:captureResult.hud?.inventory?.rows[0]?.quantity??null,sprite:!!captureResult.hud?.inventory?.rows[0]?.sprite,gold:captureResult.hud?.market?.rows[0]?.gold??null,unit:captureResult.hud?.market?.rows[0]?.unit??null,visible:liveViews().get(pcB.id)?.visible}))
      assert(captureResult.authorized&&captureResult.hud?.inventory?.rows[0]?.quantity===52&&!!captureResult.hud.inventory.rows[0].sprite&&captureResult.hud.market?.rows[0]?.gold===77&&captureResult.hud.market.rows[0].unit===true,'explicit visible capture and gold offer unit price')
      assert(!(await liveCommand('read') as {authorized:boolean}).authorized,'capture lease released')
      await wait(1100)
      await openCompanion('Companion B')
      await until(()=>run('document.querySelector("[data-testid=inventory-slice] tbody")?.textContent.includes("Capture fixture52")'),'capture opening shows real rows')
      await secondContents.executeJavaScript('document.querySelector("#bolsa-corpo").hidden=true;document.querySelector(".cmi-painel").hidden=true')
      await until(()=>run('document.querySelector("[data-testid=inventory-slice]")?.dataset.captured==="true"&&document.querySelector("[data-testid=market-slice]")?.dataset.captured==="true"'),'capture fallback explicitly labeled')
      await pcClick('return')
      console.log('Verified PC4 v3 loaded sprite, explicit visible pre-panel capture, gold offer unit price, released lease and labeled fallback')
      // V4: the fixture begins with all inventory UI closed. No user opens the bag.
      const automaticDashboard=Buffer.from(JSON.stringify({version:4,provider:'pokeidle.autonomous.v4',sections:['inventory','market'],metrics:['trainer','pokemon','profit','kills','captures'],intervals:[1000,5000],defaultInterval:5000}))
      const automaticManifest={...nextManifest,version:'0.2.2',files:[{path:'dashboard.json',size:automaticDashboard.length,sha256:createHash('sha256').update(automaticDashboard).digest('hex')}]}
      await writeFile(packageFile,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(automaticManifest)).toString('base64')},{path:'dashboard.json',base64:automaticDashboard.toString('base64')}]}))
      assert(await run('window.idleproject.extensionCommand({kind:"pick"}).then(s=>s.status==="ok")'),'automatic package update')
      await secondContents.executeJavaScript("(() => {\n document.querySelector('#bolsa-corpo')?.remove();\n document.querySelector('#cm-hist-corpo')?.remove();\n document.querySelector('.cmi-painel')?.remove();\n document.body.insertAdjacentHTML('beforeend','<button id=\"btn-bolsa\">Backpack</button><div id=\"modal\" class=\"hidden\" hidden><div class=\"modal-caixa\" data-modal=\"bolsa\"><button id=\"modal-voltar\">Back</button><button id=\"modal-fechar\">Close</button><div id=\"bolsa-corpo\" data-bolso=\"\"></div></div></div>');\n const modal=document.querySelector('#modal'),host=document.querySelector('#bolsa-corpo');\n document.body.dataset.autoScans='0';document.body.dataset.autoItems='0';document.body.dataset.autoForbidden='0';document.body.dataset.autoQuantity='52';document.body.dataset.newLoot='0';\n const hub=()=>{\n  host.dataset.bolso='';\n  host.innerHTML='<div class=\"mochila-bolsos\">'+['treinador','raros','pedras','banco'].map(id=>'<button class=\"mochila-bolso\" data-aba=\"'+id+'\">'+id+'</button>').join('')+'</div>';\n  host.querySelector('.mochila-bolsos').onclick=e=>{\n   const id=e.target.dataset.aba;\n   if(id==='banco'){document.body.dataset.autoForbidden='1';return;}\n   host.dataset.bolso=id;\n   const rows=id==='treinador'?'<div class=\"bolsa-card\" data-chave=\"i9\"><div class=\"mk-ico\"><img src=\"/assets/delayed-item.png\" width=\"16\" height=\"16\"></div><div class=\"mk-nome\">Automatic potion</div><div class=\"bolsa-qtd\"><b>'+document.body.dataset.autoQuantity+'</b></div></div>':id==='pedras'&&document.body.dataset.newLoot==='1'?'<div class=\"bolsa-card\" data-chave=\"i876543\"><div class=\"mk-ico\"><img src=\"/assets/new-stone.png\" width=\"16\" height=\"16\"></div><div class=\"mk-nome\">Previously unseen stone</div><div class=\"bolsa-qtd\"><b>19</b></div></div>':id==='raros'&&document.body.dataset.newLoot==='0'?'<div class=\"bolsa-card\" data-chave=\"b9\"><div class=\"mk-nome\">Automatic ball</div><div class=\"bolsa-qtd\"><b>12</b></div></div>':'<div class=\"aviso-modal\">Empty</div>';\n   host.innerHTML='<div class=\"bolsa-grade\">'+rows+'</div>';\n   host.querySelectorAll('.bolsa-card').forEach(c=>c.onclick=()=>{document.body.dataset.autoItems='1';});\n  };\n };\n document.querySelector('#btn-bolsa').onclick=()=>{document.body.dataset.autoScans=String(Number(document.body.dataset.autoScans)+1);modal.hidden=false;modal.classList.remove('hidden');hub();};\n document.querySelector('#modal-voltar').onclick=hub;\n document.querySelector('#modal-fechar').onclick=()=>{modal.hidden=true;modal.classList.add('hidden');};\n return true;\n})()")
      await openCompanion('Companion B')
      await until(()=>run('!!document.querySelector("[data-companion-action=enable]")'),'automatic new consent')
      assert(await secondContents.executeJavaScript('document.body.dataset.autoScans==="0"&&document.querySelector("#modal").hidden'),'no automatic action before consent')
      await pcClick('enable')
      await until(()=>run('document.querySelector("[data-companion-section=dashboard]")?.getAttribute("aria-pressed")==="true"&&!document.querySelector("[data-testid=inventory-slice]")?.checkVisibility()&&document.querySelector("[data-testid=hunt-analyzer]")?.checkVisibility()'),'compact dashboard hides detailed inventory')
      await run('document.querySelector("[data-companion-section=inventory]").click()')
      await until(()=>run('document.querySelector("[data-testid=inventory-slice]")?.checkVisibility()&&!document.querySelector("[data-testid=hunt-analyzer]")?.checkVisibility()'),'inventory tab replaces overview')
      await until(()=>run('document.querySelector("[data-testid=inventory-slice] tbody")?.textContent.includes("Automatic potion52")&&document.querySelector("[data-testid=inventory-slice] tbody")?.textContent.includes("Automatic ball12")'),'automatic inventory without manual navigation')
      assert(await secondContents.executeJavaScript('document.body.dataset.autoScans==="1"&&document.body.dataset.autoItems==="0"&&document.body.dataset.autoForbidden==="0"&&document.querySelector("#modal").hidden'),'bounded automatic visit closes modal and never clicks items')
      assert(await run('!document.querySelector("[data-testid=inventory-slice] tbody").textContent.includes("Previously unseen stone")'),'new item absent before acquisition')
      // Simulate the game acquiring a previously unknown ID and loading its public asset.
      // This is fixture-only; the production adapter never requests extra images.
      await secondContents.executeJavaScript('document.body.dataset.autoQuantity="67";document.body.dataset.newLoot="1";const img=new Image();img.src="/assets/new-stone.png";img.decode()')
      await wait(2000)
      assert(await secondContents.executeJavaScript('document.body.dataset.autoScans==="1"'),'inventory scan independent of fast HUD cadence')
      await wait(14000)
      await until(()=>run('document.querySelector("[data-testid=inventory-slice] tbody")?.textContent.includes("Automatic potion67")'),'automatic inventory refresh')
      assert(await secondContents.executeJavaScript('document.body.dataset.autoScans==="2"&&document.querySelector("#modal").hidden'),'automatic refresh restores modal')
      await until(()=>run('!![...document.querySelectorAll("[data-testid=inventory-slice] tbody tr")].find(r=>r.textContent.includes("Automatic potion"))?.querySelector("img[data-testid=item-sprite]")?.naturalWidth'),'automatic inventory delayed sprite')
      await until(()=>run('(()=>{const rows=[...document.querySelectorAll("[data-testid=inventory-slice] tbody tr")],fresh=rows.find(r=>r.textContent.includes("Previously unseen stone19")),prior=rows.find(r=>r.textContent.includes("Automatic potion67")),a=fresh?.querySelector("img[data-testid=item-sprite]"),b=prior?.querySelector("img[data-testid=item-sprite]");return !!a?.naturalWidth&&!!b?.naturalWidth&&a.src!==b.src&&!rows.some(r=>r.textContent.includes("Automatic ball"))})()'),'new item discovered with its own sprite and quantity; consumed item removed')
      await run('document.querySelector("[data-companion-section=market]").click()')
      await until(()=>run('document.querySelector("[data-testid=market-slice]")?.checkVisibility()&&!document.querySelector("[data-testid=inventory-slice]")?.checkVisibility()'),'RMT tab isolates market')
      await run('document.querySelector("[data-companion-section=hunt]").click()')
      await until(()=>run('document.querySelector("[data-testid=hunt-analyzer]")?.checkVisibility()&&!document.querySelector("[data-companion-value=level]")?.checkVisibility()&&document.querySelector("[data-companion-action=return]")?.checkVisibility()&&document.querySelector("[data-companion-action=interval]")?.checkVisibility()'),'Hunt tab and fixed controls')
      await run('document.querySelector("[data-companion-section=dashboard]").click()')
      await until(()=>run('document.querySelector("[data-companion-value=level]")?.checkVisibility()'),'dashboard navigation restored')
      await pcClick('return')
      assert(!(await liveCommand('read') as {authorized:boolean}).authorized,'automatic lease closed')
      console.log('Verified PC4.1 automatic inventory categories: no manual navigation, renewed grant, safe category whitelist, periodic refreshed quantities, delayed sprite, restored game modal and companion navigation')
      // V6 authorizes a fresh public history and catalog read, not a trade.
      // The prior grant's scan must not be reused. Let the per-view 15s gate
      // expire so this new grant gets its own inventory sample before the RMT read.
      await wait(15000)
      const marketDashboard=Buffer.from(JSON.stringify({version:6,provider:'pokeidle.catalog.v6',sections:['inventory','market'],metrics:['trainer','pokemon','profit','kills','captures'],intervals:[1000,5000],defaultInterval:5000}))
      const marketManifest={...automaticManifest,version:'0.2.4',files:[{path:'dashboard.json',size:marketDashboard.length,sha256:createHash('sha256').update(marketDashboard).digest('hex')}]}
      await writeFile(packageFile,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(marketManifest)).toString('base64')},{path:'dashboard.json',base64:marketDashboard.toString('base64')}]}))
      assert(await run('window.idleproject.extensionCommand({kind:"pick"}).then(s=>s.status==="ok")'),'RMT package update')
      await secondContents.executeJavaScript("(() => {\n const modal=document.querySelector('#modal'),box=modal.querySelector('.modal-caixa');\n const oldOpen=document.querySelector('#btn-bolsa').onclick;\n document.querySelector('#btn-bolsa').onclick=()=>{box.dataset.modal='bolsa';oldOpen();};\n document.body.dataset.marketOpens='0';document.body.dataset.historyOpens='0';document.body.dataset.economicClicks='0';\n document.body.insertAdjacentHTML('beforeend','<div class=\"menu-topo\"><button data-modal=\"community\">RMT</button></div>');\n const historyMarkup='<div class=\"cm-hist-lista global\"><div class=\"cm-hist-linha\"><span class=\"cm-hist-item\">Fixture trade x 2</span><span class=\"cm-hist-nick\">PRIVATE_SELLER</span><span class=\"cm-hist-valor\"><span class=\"cm-preco\"><span class=\"mk-moeda\"><img alt=\"ouro\" width=\"14\" height=\"14\">246</span></span></span></div><div class=\"cm-hist-linha\"><span class=\"cm-hist-item\">Excluded gem</span><span class=\"cm-hist-valor\"><span class=\"cm-preco orb\">40</span></span></div><div class=\"cm-hist-linha\"><span class=\"cm-hist-item\"><span class=\"cm-hist-orb\">Excluded transfer</span></span><span class=\"cm-hist-valor\"><span class=\"cm-preco\"><span class=\"mk-moeda\"><img alt=\"ouro\" width=\"14\" height=\"14\">20</span></span></span></div></div>';\n document.querySelector('.menu-topo button[data-modal=\"community\"]').onclick=()=>{\n  box.dataset.modal='community';modal.hidden=false;modal.classList.remove('hidden');\n  document.body.dataset.marketOpens=String(Number(document.body.dataset.marketOpens)+1);\n  box.querySelector('#cm-lista')?.remove();\n  box.insertAdjacentHTML('beforeend','<div id=\"cm-lista\" class=\"cm-lista-itens\"><div class=\"cmi-tabela\"><button class=\"cmi-linha\"><span class=\"cmi-nome\"><b>Stale fixture</b></span><span class=\"cmi-precos\"><span class=\"cmi-de\"><span class=\"cm-preco\"><span class=\"mk-moeda\"><img alt=\"ouro\">999</span></span></span></span></button></div></div>');\n  const table=box.querySelector('.cmi-tabela');\n  setTimeout(()=>{if(table.isConnected)table.innerHTML='<button class=\"cmi-linha\" data-item=\"876543\"><span class=\"cmi-ico\"><img src=\"/assets/new-stone.png\" width=\"16\" height=\"16\"></span><span class=\"cmi-nome\"><b>Active fixture stone</b></span><span class=\"cmi-precos\"><span class=\"cmi-de\"><span class=\"cm-preco\" title=\"1.234\"><span class=\"mk-moeda\"><img alt=\"ouro\">1.2k</span></span></span></span></button><button class=\"cmi-linha\"><span class=\"cmi-nome\"><b>Gem only fixture</b></span><span class=\"cmi-precos\"><span class=\"cmi-de\"><span class=\"cm-preco orb\">10</span></span></span></button>';},250);\n  box.querySelector('#cm-historico-global')?.remove();\n  box.insertAdjacentHTML('beforeend','<button id=\"cm-historico-global\">Price history</button><button id=\"fixture-buy\">Buy</button>');\n  box.querySelector('#fixture-buy').onclick=()=>{document.body.dataset.economicClicks='1';};\n  box.querySelector('#cm-historico-global').onclick=()=>{\n   document.body.dataset.historyOpens=String(Number(document.body.dataset.historyOpens)+1);\n   box.insertAdjacentHTML('beforeend','<div class=\"cm-folha\"><button class=\"cm-fechar\">Close</button><div id=\"cm-hist-corpo\" class=\"cm-hist cm-hist-global\"><div class=\"cm-vazio\">…</div></div></div>');\n   const sheet=box.querySelector('.cm-folha'),host=sheet.querySelector('#cm-hist-corpo');\n   sheet.querySelector('.cm-fechar').onclick=()=>sheet.remove();\n   setTimeout(()=>{if(host.isConnected)host.innerHTML=historyMarkup;},150);\n  };\n };\n return true;\n})()")
      await openCompanion('Companion B')
      try {
        await until(()=>run('!!document.querySelector("[data-companion-action=enable]")'),'RMT scope renewed consent')
      } catch(error) {
        console.error('RMT consent fixture state',JSON.stringify({
          visible:win.isVisible(),minimized:win.isMinimized(),correctPanel:await panelAccount(pcB.id),
          panel:await run('!!document.querySelector("[data-testid=companion-panel]")'),
          actions:await run('Array.from(document.querySelectorAll("[data-companion-action]"),el=>el.dataset.companionAction)'),
          opened:await secondContents.executeJavaScript('document.body.dataset.marketOpens')
        }))
        throw error
      }
      assert(await secondContents.executeJavaScript('document.body.dataset.marketOpens==="0"'),'no RMT before grant')
      await pcClick('enable')
      await run('document.querySelector("[data-companion-section=market]").click()')
      await until(()=>run('document.querySelector("[data-testid=market-slice] tbody")?.textContent.includes("Fixture trade x 2")&&document.querySelector("[data-testid=market-slice] tbody")?.textContent.includes("246")'),'automatic delayed RMT history')
      assert(await run('document.querySelectorAll("[data-testid=market-slice] tbody tr").length===1&&!document.querySelector("[data-testid=market-slice]").textContent.includes("PRIVATE_SELLER")'),'gold history excludes gems, transfers and identities')
      assert(await secondContents.executeJavaScript('document.body.dataset.marketOpens==="1"&&document.body.dataset.historyOpens==="1"&&document.body.dataset.economicClicks==="0"&&document.querySelector("#modal").hidden&&!document.querySelector(".cm-folha")'),'RMT read restores both layers without trade')
      await run('document.querySelector("[data-market-section=catalog]").click()')
      await until(()=>run('document.querySelector("[data-testid=catalog-slice] tbody")?.textContent.includes("Active fixture stone")'),'fresh catalog separate from history')
      assert(await run('document.querySelectorAll("[data-testid=catalog-slice] tbody tr").length===1&&document.querySelector("[data-testid=catalog-slice] tbody").textContent.replace(/[^0-9]/g,"")==="1234"&&!document.querySelector("[data-testid=catalog-slice]").textContent.includes("Stale fixture")'),'exact gold minimum excludes cached rows and gems')
      await until(()=>run('!!document.querySelector("[data-testid=catalog-slice] img[data-testid=market-sprite]")?.naturalWidth&&!!document.querySelector("[data-market-category] option[value=stone]")'),'RMT sprite and public-ID backpack category')
      await run('document.querySelector("[data-market-view=grid]").click()')
      await until(()=>run('document.querySelector("[data-testid=market-card-grid]")?.textContent.includes("Active fixture stone")&&!!document.querySelector("[data-testid=market-card-grid] img[data-testid=market-sprite]")?.naturalWidth'),'RMT cards with decoded sprite')
      await run('(()=>{const n=document.querySelector("[data-market-search]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(n,"absent");n.dispatchEvent(new Event("input",{bubbles:true}));})()')
      await until(()=>run('!document.querySelector("[data-testid=market-card-grid]")&&document.querySelector("[data-testid=market-result-count]")?.textContent.includes("0/1")'),'local RMT search excludes unmatched item')
      await run('(()=>{const n=document.querySelector("[data-market-search]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(n,"stone");n.dispatchEvent(new Event("input",{bubbles:true}));})()')
      await until(()=>run('document.querySelector("[data-testid=market-card-grid]")?.textContent.includes("Active fixture stone")'),'local RMT search finds item')
      await run('document.querySelector("[data-market-view=list]").click()')
      await until(()=>run('document.querySelector("[data-testid=catalog-slice] tbody")?.textContent.includes("Active fixture stone")'),'RMT list restored')
      await run('document.querySelector("[data-market-section=history]").click()')
      await until(()=>run('document.querySelector("[data-testid=market-slice] tbody")?.textContent.includes("Fixture trade x 2")'),'history restored')
      await wait(2100)
      assert(await secondContents.executeJavaScript('document.body.dataset.marketOpens==="1"'),'fast HUD does not repeat market queries')
      await pcClick('return')
      assert(!(await liveCommand('read') as {authorized:boolean}).authorized,'RMT lease released')
      console.log('Verified automatic RMT v6: delayed first page and fresh catalog, exact gold minimum, stale/gem exclusion, separate tabs, scope consent, no trade, restored modal and independent cadence')
      // Exercise the actual V6 reader on synthetic grouped species cards. The
      // canvases are initially empty and receive distinct frames asynchronously.
      await secondContents.executeJavaScript(`(() => {
        const opener=document.querySelector('.menu-topo button[data-modal="community"]'),old=opener.onclick;
        opener.onclick=()=>{
          old();
          const root=document.querySelector('#cm-lista');
          root.classList.remove('cm-lista-itens');
          const card=(name,gold)=>'<div class="cm-card-especie"><div class="cm-arte"><canvas width="32" height="32"></canvas></div><span class="cm-nome-txt">'+name+'</span><div class="cm-rodape"><div class="cm-fav-item-preco"><span class="cm-preco"><span class="mk-moeda"><img alt="ouro" width="14" height="14">'+gold+'</span></span></div></div></div>';
          root.innerHTML=card('Fixture ancient',101)+card('Fixture brave',202)+card('Fixture pending',303);
          // The native adapter requires newly rendered rows after opening.
          setTimeout(()=>{
            root.innerHTML=card('Fixture ancient',101)+card('Fixture brave',202)+card('Fixture pending',303);
            setTimeout(()=>{
              const canvases=root.querySelectorAll('canvas');
              for(let i=0;i<2;i++){const ctx=canvases[i].getContext('2d');ctx.fillStyle=i?'blue':'red';ctx.fillRect(4,4,24,24);}
            },250);
          },100);
        };
      })()`)
      const speciesResult=await secondContents.executeJavaScriptInIsolatedWorld(1001,[{code:READ_MARKET_CATALOG}],false)
      const species=projectCatalog(speciesResult?.catalog).rows
      assert(species.length===3&&species[0].kind==='species'&&species[0].gold===101&&species[1].gold===202&&!!species[0].sprite&&!!species[1].sprite&&species[0].sprite!==species[1].sprite&&!species[2].sprite,'grouped RMT species: delayed distinct native canvas PNGs; blank remains unavailable')
      assert(await secondContents.executeJavaScript('document.querySelector("#modal").hidden&&!document.querySelector(".cm-folha")&&document.body.dataset.economicClicks==="0"'),'grouped species read restores modal without trade')
      console.log('Verified grouped species canvas capture, delayed frames, distinct sprites, blank fallback and modal restoration')

      // V7 observes native settings, never clicks or writes them.
      const automationDashboard=Buffer.from(JSON.stringify({version:7,provider:'pokeidle.automation.v7',sections:['inventory','market','automation'],metrics:['trainer','pokemon','profit','kills','captures'],intervals:[1000,5000],defaultInterval:5000}))
      const automationManifest={...marketManifest,version:'0.2.5',files:[{path:'dashboard.json',size:automationDashboard.length,sha256:createHash('sha256').update(automationDashboard).digest('hex')}]}
      await writeFile(packageFile,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(automationManifest)).toString('base64')},{path:'dashboard.json',base64:automationDashboard.toString('base64')}]}))
      assert(await run('window.idleproject.extensionCommand({kind:"pick"}).then(s=>s.status==="ok")'),'native automation package update')
      await secondContents.executeJavaScript(`(() => {
        const ids=['auto-ball-captura','auto-ball-sem-parar','auto-revive','auto-potion','auto-voltar-hunt'];
        const p=document.createElement('div');p.id='p-auto';
        for(const id of ids){const box=document.createElement('input');box.type='checkbox';box.id=id;box.checked=id==='auto-revive';box.addEventListener('change',()=>{document.body.dataset.automationWrites='1'});p.append(box);}
        document.body.append(p);document.body.dataset.automationWrites='0';
      })()`)
      await openCompanion('Companion B')
      await until(()=>run('!!document.querySelector("[data-companion-action=enable]")'),'v7 renewed read consent')
      await run('document.querySelector("[data-companion-section=automation]").click()')
      assert(await run('document.querySelector("[data-native-setting=autoRevive]")?.dataset.state==="unknown"'),'no automation state before consent')
      await pcClick('enable')
      await until(()=>run('document.querySelector("[data-native-setting=autoRevive]")?.dataset.state==="true"&&document.querySelector("[data-native-setting=autoPotion]")?.dataset.state==="false"'),'v7 observes native states')
      await secondContents.executeJavaScript('document.querySelector("#auto-potion").checked=true')
      await until(()=>run('document.querySelector("[data-native-setting=autoPotion]")?.dataset.state==="true"'),'v7 refresh observes external fixture change')
      await secondContents.executeJavaScript('document.querySelector("#p-auto").hidden=true')
      await until(()=>run('document.querySelector("[data-native-setting=autoRevive]")?.dataset.state==="unknown"'),'v7 hidden settings unavailable')
      assert(await secondContents.executeJavaScript('document.body.dataset.automationWrites==="0"'),'v7 never writes native settings')
      await pcClick('return')
      assert(!(await liveCommand('read') as {authorized:boolean}).authorized,'v7 closed lease')
      console.log('Verified native automation v7: renewed read consent, visible state, external change refresh, hidden state unavailable, no writes')
      await openCompanion('Companion B')
      await until(async()=> (await liveCommand('status') as {authorized:boolean}).authorized,'Performance Companion lease opened')
      await openPerformance()
      await until(()=>run('!document.querySelector("[data-testid=companion-panel]")'),'Performance closes Companion panel')
      await until(async()=>!(await liveCommand('status') as {authorized:boolean}).authorized,'Performance revokes Companion lease')
      await escapePerformance()
      assert(await run('!document.querySelector("[data-testid=companion-panel]")'),'Performance return unexpectedly reopened Companion')
      console.log('Verified Performance navigation closes the existing Companion lease without reopening')
      // Diagnostic observer limited to the isolated synthetic Companion fixture.
      await run(`(()=>{const events=[];let last='';const add=(event)=>{events.push({at:Math.round(performance.now()),...event});if(events.length>64)events.shift()};const collect=()=>{const p=document.querySelector('[data-testid=companion-panel]'),a=document.querySelector('[data-app-page][aria-current=page]'),d=document.querySelector('[role=dialog]');const current={panel:!!p,version:p?.querySelector('h2 span')?.textContent??null,section:p?.querySelector('[data-companion-section][aria-pressed=true]')?.dataset.companionSection??null,page:a?.dataset.appPage??'game',dialog:!!d,visibility:document.visibilityState};const value=JSON.stringify(current);if(value!==last){last=value;add(current)}};const observer=new MutationObserver(collect);observer.observe(document.querySelector('#root'),{childList:true,subtree:true,attributes:true,attributeFilter:['aria-current','aria-pressed','data-testid']});const escape=e=>{if(e.key==='Escape')add({escape:true,trusted:e.isTrusted})};const off=window.idleproject.onExtensionChanged(()=>add({extensionChanged:true}));window.addEventListener('keydown',escape,true);window.__pf2CompanionTrace={events,stop:()=>{observer.disconnect();off();window.removeEventListener('keydown',escape,true)}};collect();return true})()`)
      const controlDashboard=Buffer.from(JSON.stringify({version:8,provider:'pokeidle.native-controls.v8',sections:['inventory','market','automation'],metrics:['trainer','pokemon','profit','kills','captures'],intervals:[1000,5000],defaultInterval:5000}))
      const controlManifest={...automationManifest,version:'0.2.6',files:[{path:'dashboard.json',size:controlDashboard.length,sha256:createHash('sha256').update(controlDashboard).digest('hex')}]}
      await writeFile(packageFile,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(controlManifest)).toString('base64')},{path:'dashboard.json',base64:controlDashboard.toString('base64')}]}))
      assert(await run('window.idleproject.extensionCommand({kind:"pick"}).then(s=>s.status==="ok")'),'native control package update')
      await secondContents.executeJavaScript(`(() => {
        document.querySelector('#p-auto').hidden=false;
        document.querySelector('#tr-ativos')?.remove();
        const vip=document.createElement('div');vip.id='tr-ativos';vip.innerHTML='<button class="tr-ativo vip"><span class="selo-vip">VIP</span><span class="tr-ativo-tempo" data-ate="'+(Date.now()+86400000)+'">1d</span></button>';document.body.append(vip);
        const a=document.querySelector('#auto-ball-captura'),b=document.querySelector('#auto-ball-sem-parar');
        a.addEventListener('change',()=>{if(a.checked)b.checked=false;document.body.dataset.captureClicks=String(Number(document.body.dataset.captureClicks??0)+1)});
        b.addEventListener('change',()=>{if(b.checked)a.checked=false;document.body.dataset.captureClicks=String(Number(document.body.dataset.captureClicks??0)+1)});
        document.body.dataset.captureClicks='0';
      })()`)
      await openCompanion('Companion B')
      await pcClick('enable')
      await run('document.querySelector("[data-companion-section=automation]").click()')
      const clickNative=async(key:string)=>{
        try {await until(()=>run('(()=>{const b=document.querySelector("[data-native-control='+key+']");if(!b||b.disabled)return false;b.click();return true})()'),'native control '+key)}
        catch(error){
          const detail=await run('(()=>({visible:document.visibilityState,busy:document.querySelector("[data-testid=companion-panel]")?.getAttribute("aria-busy"),interval:document.querySelector("[data-companion-action=interval]")?.value,outcome:document.querySelector("[data-automation-outcome]")?.dataset.automationOutcome,controls:[...document.querySelectorAll("[data-native-control]")].map(b=>({key:b.dataset.nativeControl,disabled:b.disabled,checked:b.getAttribute("aria-checked")})),states:[...document.querySelectorAll("[data-native-setting]")].map(e=>({key:e.dataset.nativeSetting,state:e.dataset.state}))}))()')
          console.error('Native control verification diagnostic',key,JSON.stringify(detail))
          const current=await state()
          console.error('V8 lifecycle trace '+JSON.stringify({activeTabIsCompanion:current.activeTabId===pcB.tabId,accountRunning:current.accounts[pcB.id]?.status==='running',poppedOut:current.accounts[pcB.id]?.poppedOut,viewVisible:liveViews().get(pcB.id)?.visible,trace:await run('window.__pf2CompanionTrace?.events??[]')}))
          throw error
        }
      }
      await until(()=>run('document.querySelector("[data-native-control=captureUntilCaught]")?.disabled===false'),'v8 VIP observed')
      dialog.showMessageBox=async()=>({response:0,checkboxChecked:false})
      await clickNative('captureUntilCaught')
      await until(()=>run('!!document.querySelector("[data-automation-outcome=cancelled]")'),'cancelled native operation')
      assert(await secondContents.executeJavaScript('document.body.dataset.captureClicks==="0"'),'cancelled action does not click')
      dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})
      await clickNative('captureUntilCaught')
      await until(()=>run('!!document.querySelector("[data-automation-outcome=dispatched]")'),'native dispatch not server ack')
      await until(()=>run('document.querySelector("[data-native-setting=captureUntilCaught]")?.dataset.state==="true"'),'capture enabled observed')
      assert(await secondContents.executeJavaScript('document.body.dataset.captureClicks==="1"'),'single native click')
      await wait(3100)
      await clickNative('continuousCapture')
      // UP3 isolated diagnostic only: on failure record synthetic native checks and renderer projection.
      const recordCaptureFailure=async(label:string)=>{
        const native=await secondContents.executeJavaScript(`(()=>({untilCaught:document.querySelector('#auto-ball-captura')?.checked??null,continuous:document.querySelector('#auto-ball-sem-parar')?.checked??null,visible:document.querySelector('#p-auto')?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})??false,clickCount:Number(document.body.dataset.captureClicks??-1)}))()`).catch(()=>null)
        const rendered=await run(`(()=>({visible:document.visibilityState,busy:document.querySelector('[data-testid=companion-panel]')?.getAttribute('aria-busy')??null,interval:document.querySelector('[data-companion-action=interval]')?.value??null,outcome:document.querySelector('[data-automation-outcome]')?.dataset.automationOutcome??null,controls:[...document.querySelectorAll('[data-native-control]')].map(b=>({key:b.dataset.nativeControl,disabled:b.disabled,checked:b.getAttribute('aria-checked')})),states:[...document.querySelectorAll('[data-native-setting]')].map(e=>({key:e.dataset.nativeSetting,state:e.dataset.state}))}))()`).catch(()=>null)
        const current=await state().catch(()=>null)
        const diagnostic={label,native,rendered,activeTabIsCompanion:current?.activeTabId===pcB.tabId,accountRunning:current?.accounts[pcB.id]?.status==='running',viewVisible:liveViews().get(pcB.id)?.visible??null,trace:await run('window.__pf2CompanionTrace?.events??[]').catch(()=>[])}
        console.error('UP3_DIAG_NATIVE_CAPTURE '+JSON.stringify(diagnostic))
        await writeFile(join(app.getPath('userData'),'up3-native-capture-diagnostic.json'),JSON.stringify(diagnostic)).catch(()=>{})
      }
      try {await until(()=>run('document.querySelector("[data-native-setting=continuousCapture]")?.dataset.state==="true"&&document.querySelector("[data-native-setting=captureUntilCaught]")?.dataset.state==="false"'),'native mutually exclusive capture')} catch(error){await recordCaptureFailure("native mutually exclusive capture").catch(()=>{});throw error}
      await wait(3100)
      await clickNative('continuousCapture')
      try {await until(()=>run('document.querySelector("[data-native-setting=continuousCapture]")?.dataset.state==="false"'),'capture disabled observed')} catch(error){await recordCaptureFailure("capture disabled observed").catch(()=>{});throw error}
      assert(await secondContents.executeJavaScript('document.body.dataset.captureClicks==="3"'),'exactly three confirmed native clicks')
      await secondContents.executeJavaScript('document.querySelector("#tr-ativos").remove()')
      await until(()=>run('document.querySelector("[data-native-control=captureUntilCaught]")?.disabled===true'),'missing VIP blocks activation')
      // PC7: invalidate a pending native confirmation before it can dispatch.
      // The fixture holds the dialog while the owner closes the selected panel.
      await pcClick('pause')
      await until(()=>run('document.querySelector("[data-testid=companion-panel]")?.getAttribute("aria-busy")==="false"'),'idle before delayed confirmation')
      await secondContents.executeJavaScript('document.body.dataset.reviveClicks="0";document.querySelector("#auto-revive").addEventListener("change",()=>{document.body.dataset.reviveClicks="1"})')
      let releaseConfirmation!:()=>void
      const confirmationHeld=new Promise<void>(resolve=>{releaseConfirmation=resolve})
      let confirmationOpened=false
      dialog.showMessageBox=async()=>{confirmationOpened=true;await confirmationHeld;return {response:1,checkboxChecked:false}}
      const delayedWrite=run('window.idleproject.companionCommand('+JSON.stringify({kind:'automationSet',accountId:pcB.id,key:'autoRevive',desired:false,expected:true})+')')
      try {
        await until(async()=>confirmationOpened,'PC7 native confirmation pending')
        await pcClick('return')
        await until(()=>run('!document.querySelector("[data-testid=companion-panel]")'),'PC7 panel closed during confirmation')
        await until(async()=>!(await liveCommand('status') as {authorized:boolean}).authorized,'PC7 pending confirmation lease revoked')
      } finally {
        releaseConfirmation()
        dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})
      }
      const delayedOutcome=await delayedWrite as {authorized:boolean;automationOutcome?:string}
      assert(!delayedOutcome.authorized&&delayedOutcome.automationOutcome==='blocked','PC7 delayed confirmation rejected after panel close')
      assert(await secondContents.executeJavaScript('document.querySelector("#auto-revive").checked===true&&document.body.dataset.reviveClicks==="0"&&document.body.dataset.captureClicks==="3"'),'PC7 no late native click after closure')
      console.log('Verified PC7 pending native confirmation invalidated on panel closure; no late setting write')

      assert(!(await liveCommand('read') as {authorized:boolean}).authorized,'v8 closed lease')
      console.log('V8 lifecycle trace '+JSON.stringify(await run('window.__pf2CompanionTrace?.events??[]')))
      await run('window.__pf2CompanionTrace?.stop();delete window.__pf2CompanionTrace')
      console.log('Verified native controls v8: renewed consent, per-change confirmation/cancel, one native click, capture exclusivity, disable and missing VIP guard; server acknowledgement not claimed')

      const simulatorDashboard=Buffer.from(JSON.stringify({version:9,provider:'pokeidle.simulator.v9',sections:['inventory','market','automation','simulator'],metrics:['trainer','pokemon','profit','kills','captures'],intervals:[1000,5000],defaultInterval:5000}))
      const simulatorManifest={...controlManifest,version:'0.3.0',engine:'>=0.4.15 <1.0.0',files:[{path:'dashboard.json',size:simulatorDashboard.length,sha256:createHash('sha256').update(simulatorDashboard).digest('hex')}]}
      await writeFile(packageFile,JSON.stringify({format:1,entries:[{path:'manifest.json',base64:Buffer.from(JSON.stringify(simulatorManifest)).toString('base64')},{path:'dashboard.json',base64:simulatorDashboard.toString('base64')}]}))
      assert(await run('window.idleproject.extensionCommand({kind:"pick"}).then(s=>s.status==="ok")'),'offline simulator package update')
      await openCompanion('Companion B')
      await until(()=>run('!!document.querySelector("[data-companion-action=enable]")'),'v9 updated package requires renewed live read consent')
      const clicksBefore=await secondContents.executeJavaScript('document.body.dataset.captureClicks')
      await run('document.querySelector("[data-companion-section=simulator]").click()')
      await until(()=>run('!!document.querySelector("[data-sim-run]")'),'offline simulator visible')
      assert(!(await liveCommand('status') as {authorized:boolean}).authorized,'simulator does not grant live access')
      await run('document.querySelector("[data-sim-run]").click()')
      await until(()=>run('document.querySelectorAll("[data-sim-reason=simulated]").length===2&&!!document.querySelector("[data-sim-reason=duplicate]")&&!!document.querySelector("[data-sim-reason=stale]")&&!!document.querySelector("[data-sim-reason=stopped]")'),'synthetic ledger and blocked decisions')
      assert(await secondContents.executeJavaScript('document.body.dataset.captureClicks')===clicksBefore,'simulator never activates game controls')
      await pcClick('return')
      console.log('Verified PC5 v9 offline simulator: SDK install, runs before live grant, fictional audit, duplicate/stale/stop, no native clicks')

      const installed=await run('window.idleproject.extensionCommand({kind:"list"}).then(s=>s.entries.find(e=>e.manifest.id==="idleproject.pokeidle"))') as {digest:string}
      assert(await run('window.idleproject.extensionCommand('+JSON.stringify({kind:'remove',id:'idleproject.pokeidle',digest:installed.digest})+').then(s=>s.entries.length===0)'),'dynamic package uninstall')
      await until(()=>run('!document.querySelector("button[aria-label=\\"PokeIdle Companion\\"]")'),'uninstall hides Companion')
      assert(!(await liveCommand('read') as {authorized:boolean}).authorized,'removed package retained read access')
      console.log('Verified installed dynamic Companion: 5s default, 1s refresh, persisted preference, reopen, navigation rebind, saved revocation, update invalidates consent and changes layout, uninstall removes panel')
      await run('window.idleproject.dispatch('+JSON.stringify({type:'tab/delete',id:pcTab,wipeAccounts:true})+')')
      await until(async()=>!(await state()).tabs.length&&!liveViews().has(pcA.id)&&!liveViews().has(pcB.id),'Companion cleanup')
      assert(await run('window.idleproject.extensionCommand({kind:"list"}).then(s=>s.entries.length===0)'),'Companion package remains removed')
      dialog.showOpenDialog=originalOpen;dialog.showMessageBox=originalMessage
      console.log('Verified PC2 native Companion: direct full account bounds, return to game, per-account consent/read/revoke, no stale account data, four locales, theme, Escape and stop')
      await until(()=>run('Boolean(document.querySelector("#games-hub"))'),'Hub after cleanup')
    } finally { app.removeListener('session-created',captureSession) }
    console.log('Verified internal referral and official launches, isolated named accounts, tab reuse, existing account open/reopen, explicit duplicate and canonical restart')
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
    assert((await state()).accounts[accountId].muted&&native.webContents.isAudioMuted(),'new account starts muted')
    await until(()=>run('!!document.querySelector("header [data-audio-state=muted].text-red-500")'),'muted red audio icon')
    await click('unmute','header')
    await until(async()=>!(await state()).accounts[accountId].muted&&!native.webContents.isAudioMuted()&&await run('!!document.querySelector("header [data-audio-state=enabled].text-emerald-500")'),'unmuted green audio icon')
    await click('mute','header')
    await until(async()=>native.webContents.isAudioMuted(),'muted again')
    await native.webContents.executeJavaScript('localStorage.setItem("hub-session","retained");window.hubTicks=0;setInterval(()=>window.hubTicks++,50)')
    if(!win.isVisible())win.showInactive()
    const stopPerformanceMetrics=startMetricsScheduler()
    const beforePerformance=await state()
    const originalUrl=native.webContents.getURL()
    const perfTicks=await native.webContents.executeJavaScript('window.hubTicks')
    await until(()=>run('!!document.querySelector("[data-tab-metrics]")'),'compact tab summary')
    await run('document.querySelector("footer [data-performance-link]").click()')
    await until(()=>run('!!document.querySelector("[data-testid=performance-page]")'),'Performance via footer')
    await until(async()=>!native.getVisible(),'Performance hides embedded native view')
    await until(()=>run('!!document.querySelector("[data-performance-sample]")?.getAttribute("data-performance-sample")'),'Performance receives real collector sample')
    await until(()=>run('(()=>{const b=document.querySelector("[data-performance-game] button");if(!b)return false;b.click();return true})()'),'expand performance game')
    await until(()=>run('!!document.querySelector("[data-performance-account]")'),'Performance account row')
    assert(await run('document.querySelectorAll("[data-performance-overview]").length===4'),'four resource tiles')
    assert(await native.webContents.executeJavaScript('window.hubTicks')>perfTicks,'Performance paused game timers')
    assert(native.webContents.getURL()===originalUrl && liveViews().get(accountId)?.view===native,'Performance replaced or reloaded native view')
    const duringPerformance=await state()
    assert(JSON.stringify(duringPerformance.tabs)===JSON.stringify(beforePerformance.tabs) && duringPerformance.accounts[accountId].status==='running' && duringPerformance.accounts[accountId].muted===beforePerformance.accounts[accountId].muted && duringPerformance.accounts[accountId].zoomFactor===beforePerformance.accounts[accountId].zoomFactor,'Performance mutated game state')
    for(const locale of LOCALES){
      await run('window.idleproject.dispatch('+JSON.stringify({type:'prefs/locale',locale})+')')
      await until(()=>run('document.querySelector("[data-testid=performance-page] h1")?.textContent.trim()==='+JSON.stringify(performanceText(locale,'title'))),'Performance locale '+locale)
    }
    await run('window.idleproject.dispatch({type:"prefs/locale",locale:"pt"})')
    await run('window.idleproject.dispatch({type:"prefs/theme",theme:"light"})')
    await until(()=>run('document.documentElement.classList.contains("light") && !!document.querySelector("[data-testid=performance-page]")'),'Performance light theme')
    await run('window.idleproject.dispatch({type:"prefs/theme",theme:"dark"})')
    const oldBounds=win.getBounds()
    try{
      win.setSize(1024,700)
      await until(()=>run('(()=>{const p=document.querySelector("[data-testid=performance-page]");return !!p && p.scrollWidth<=p.clientWidth+1 && !!document.querySelector("[data-app-page=performance]")})()'),'Performance minimum window')
    }finally{win.setBounds(oldBounds)}
    stopPerformanceMetrics()
    // Synthetic payloads only in the isolated verification suite: model a new
    // GPU process appearing between real collector ticks, as observed in PF2.
    const accumulator=new MetricsAccumulator()
    const rows=[{pid:1,creationTime:100,type:'Browser',cpu:{percentCPUUsage:1},memory:{workingSetSize:102400}},{pid:2,creationTime:100,type:'GPU',cpu:{percentCPUUsage:2},memory:{workingSetSize:51200}}]
    const metricInput:MetricInput={rows,accounts:[],before:[],after:[],shellBefore:null,shellAfter:null,mainPid:1,at:1000,monotonicMs:1000,uptimeMs:1000,systemMemory:{total:1024000,free:409600}}
    accumulator.sample(metricInput)
    const nextRows=[...rows,{pid:3,creationTime:2000,type:'GPU',cpu:{percentCPUUsage:0},memory:{workingSetSize:30720}}]
    wc.send('idleproject:metrics',accumulator.sample({...metricInput,rows:nextRows,at:2000,monotonicMs:2000,uptimeMs:2000}))
    await until(()=>run('document.querySelector("[data-testid=performance-page]")?.dataset.performanceState==="incomplete"&&document.querySelector("[data-performance-overview=appCpu]")?.textContent==="N/A"&&document.querySelector("[data-performance-overview=appRam]")?.textContent==="180 MiB"&&document.querySelector("[data-performance-overview=gpu]")?.textContent==="N/A / 80 MiB"'),'Performance incomplete GPU interval')
    wc.send('idleproject:metrics',accumulator.sample({...metricInput,rows:nextRows,at:3000,monotonicMs:3000,uptimeMs:3000}))
    await until(()=>run('document.querySelector("[data-testid=performance-page]")?.dataset.performanceState==="live"&&document.querySelector("[data-performance-overview=gpu]")?.textContent==="2% / 80 MiB"'),'Performance complete GPU interval recovered')
    await until(()=>run('document.querySelector("[data-testid=performance-page]")?.dataset.performanceState==="stale" && document.querySelector("footer [data-aggregate-metric=cpu]")?.textContent.endsWith("N/A")'),'shared metric expiry')
    wc.send('idleproject:metrics',null)
    console.log('Verified Performance incomplete GPU CPU remains unavailable, valid RAM retained and fresh complete interval recovers')
    await escapePerformance()
    await until(async()=>native.getVisible(),'Performance restores embedded view')
    assert(liveViews().get(accountId)?.view===native && await native.webContents.executeJavaScript('localStorage.getItem("hub-session")')==='retained','Performance lost session')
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
    await openPerformance()
    assert(native.getVisible() && Boolean(liveViews().get(accountId)?.poppedOut),'Performance hid popout')
    await escapePerformance()
    assert(liveViews().get(accountId)?.view===native,'Performance replaced popout')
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
    console.log('Verified Catalog startup, catalog details/search/filter/locales/theme, manual URL, background ticks, popout, Escape and archive/reopen')
    // F2: actual isolated shell and native game, no external submission.
    const supportMeta=await run('window.idleproject.getSupportMetadata()')
    assert(supportMeta.version===app.getVersion()&&supportMeta.platform===process.platform&&supportMeta.arch===process.arch&&Object.keys(supportMeta).every(k=>['version','platform','arch'].includes(k)),'minimal support metadata')
    await click('supportTitle','header')
    await until(()=>run('!!document.querySelector("[data-support-page=home]")'),'support home')
    await until(async()=>!native.getVisible(),'support overlay hides native view')
    await run('document.querySelector("[data-support-choice=help]").click()')
    await until(()=>run('!!document.querySelector("[data-support-page=help]")'),'support help')
    await click('supportBack','[role=dialog]')
    await until(()=>run('!!document.querySelector("[data-support-page=home]")'),'support home return')
    const securityOpen=shell.openExternal,securityCopy=clipboard.writeText
    const securityUrls:string[]=[]
    let securityCopies=0
    const securityCounts=()=>({opens:securityUrls.length,copies:securityCopies})
    try{
      shell.openExternal=async(url:string)=>{securityUrls.push(url);if(securityUrls.length===1)throw Error('synthetic browser failure')}
      clipboard.writeText=async()=>{securityCopies++}
      await run('document.querySelector("[data-support-choice=security]").click()')
      await until(()=>run('!!document.querySelector("[data-support-page=security]")'),'F5 security instructions')
      assert(await run('document.querySelector("[data-support-security-url]").textContent')==='https://github.com/melloxyz/IdleProject/security','F5 fixed displayed URL')
      assert(securityCounts().opens===0&&securityCounts().copies===0,'F5 instructions caused external action')
      assert(await run('!document.querySelector("#support-summary")&&!document.querySelector("[data-support-review]")'),'F5 route exposed report form')
      await click('supportSecurityOpen','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-security-result=failed]")'),'F5 browser failure')
      assert(securityCounts().opens===1&&securityCounts().copies===0,'F5 failed open side effects')
      await click('supportSecurityOpen','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-security-result=opened]")'),'F5 explicit retry')
      assert(securityCounts().opens===2&&securityCounts().copies===0&&securityUrls.every(url=>url==='https://github.com/melloxyz/IdleProject/security'),'F5 fixed security destination and no clipboard')
      await click('supportBack','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-page=home]")'),'F5 return home')
    }finally{shell.openExternal=securityOpen;clipboard.writeText=securityCopy}
    console.log('Verified F5 dedicated security route, explicit browser launch, failure/retry, fixed URL and no clipboard')

    await run('document.querySelector("[data-support-choice=bug]").click()')
    await until(()=>run('!!document.querySelector("[data-support-page=form]")'),'support form')
    await click('supportReview','[role=dialog]')
    await until(()=>run('!!document.querySelector("#support-validation")'),'support required validation')
    const setSupportField=async(id:string,value:string)=>run('(()=>{const e=document.getElementById('+JSON.stringify(id)+');if(!e)throw Error("missing support field");const proto=e.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,"value").set.call(e,'+JSON.stringify(value)+');e.dispatchEvent(new Event("input",{bubbles:true}))})()')
    await setSupportField('support-summary','Synthetic F3 title')
    await setSupportField('support-description','Synthetic report text token=privateFixtureToken')
    await until(()=>run('document.querySelector("#support-description").value==="Synthetic report text token=privateFixtureToken"'),'support draft input')
    assert(await run('Array.from(document.querySelectorAll("[data-support-opt]")).every(el=>!el.checked)'),'support optional data selected by default')
    await click('supportReview','[role=dialog]')
    await until(()=>run('!!document.querySelector("[data-support-review]")'),'support preview')
    assert(await run('(()=>{const el=document.querySelector("[data-support-review]");return el.textContent.includes("Synthetic F3 title")&&el.textContent.includes("Synthetic report text")&&!el.textContent.includes("privateFixtureToken")&&!el.textContent.includes('+JSON.stringify(app.getVersion())+')&&!el.textContent.includes("E2E Player")})()'),'support sanitized opt-out preview')
    assert(await run('!document.querySelector("[data-support-confirm]").checked'),'support explicit review')
    const supportOutput=await mkdtemp(join(tmpdir(),'idleproject-e2e-support-'))
    try {
      const reviewedContent=await run('document.querySelector("[data-support-review]").textContent') as string
      const reportPath=join(supportOutput,'report.txt')
      dialog.showSaveDialog=async()=>({canceled:false,filePath:reportPath})
      await run('document.querySelector("[data-support-confirm]").click()')
      await click('supportBundleSave','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-export-result=saved]")'),'F3 saved result')
      assert(await readFile(reportPath,'utf8')===reviewedContent,'F3 file differs from reviewed content')
      await click('supportBundleAgain','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-confirm]")&&!document.querySelector("[data-support-confirm]").disabled'),'F3 new review')
      dialog.showSaveDialog=async()=>({canceled:true,filePath:''})
      await run('document.querySelector("[data-support-confirm]").click()')
      await click('supportBundleSave','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-export-result=cancelled]")'),'F3 cancellation')
      await click('supportEdit','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-page=form]")'),'F3 edit after review')
      await run('document.querySelector("[data-support-opt=metadata]").click();document.querySelector("[data-support-opt=events]").click();document.querySelector("[data-support-opt=extensions]").click()')
      await run('(()=>{const el=document.querySelector("#support-format");Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(el,"json");el.dispatchEvent(new Event("change",{bubbles:true}))})()')
      await click('supportReview','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-review]")'),'F3 JSON preview')
      const jsonContent=await run('document.querySelector("[data-support-review]").textContent') as string
      const json=JSON.parse(jsonContent)
      assert(json.schemaVersion===1&&json.metadata.version===app.getVersion()&&Array.isArray(json.events)&&json.events.length<=50&&!jsonContent.includes('privateFixtureToken')&&!jsonContent.includes('E2E Player'),'F3 selected sanitized context')
      const originalClipboard=clipboard.writeText
      let copied=''
      try{
        clipboard.writeText=async(text:string)=>{copied=text}
        await run('document.querySelector("[data-support-confirm]").click()')
        await click('supportBundleCopy','[role=dialog]')
        await until(()=>run('!!document.querySelector("[data-support-export-result=copied]")'),'F3 copied result')
        assert(copied===jsonContent,'F3 clipboard adapter bytes differ from reviewed content')
      }finally{clipboard.writeText=originalClipboard}
    }finally{
      dialog.showSaveDialog=originalSave
      await rm(supportOutput,{recursive:true,force:true})
    }
    await click('supportEdit','[role=dialog]')
    await until(()=>run('!!document.querySelector("[data-support-page=form]")'),'F4 return to draft')
    assert(await run('document.querySelector("[data-support-destination=local]").checked'),'F4 local default')
    await run('document.querySelector("[data-support-destination=public]").click()')
    const publicClipboard=clipboard.writeText,publicOpen=shell.openExternal
    let copiedPublic='',copyCount=0
    const opens:string[]=[]
    const counts=()=>({copies:copyCount,opens:opens.length})
    try{
      clipboard.writeText=async(text:string)=>{copiedPublic=text;copyCount++}
      shell.openExternal=async(url:string)=>{opens.push(url);if(opens.length===1)throw Error('synthetic browser failure')}
      await click('supportReview','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-public-confirm]")'),'F4 public preview')
      assert(await run('!document.querySelector("[data-support-public-confirm]").checked'),'F4 default public consent')
      const markdown=await run('document.querySelector("[data-support-review]").textContent') as string
      const destination=await run('document.querySelector("[data-support-public-url]").textContent') as string
      assert(destination==='https://github.com/melloxyz/IdleProject/issues/new?template=bug-report.yml','F4 destination')
      assert(markdown.includes('# IdleProject support report')&&!markdown.includes('privateFixtureToken')&&!markdown.includes('E2E Player'),'F4 public safe preview')
      assert(counts().copies===0&&counts().opens===0,'F4 preview caused external action')
      await run('document.querySelector("[data-support-public-confirm]").click()')
      await click('supportPublicHandoff','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-public-result=copied-open-failed]")'),'F4 partial success')
      assert(copiedPublic===markdown&&counts().copies===1&&counts().opens===1&&opens[0]===destination,'F4 reviewed clipboard and fixed browser destination')
      assert(await run('!document.querySelector("[data-support-public-confirm]").checked'),'F4 retry requires explicit acknowledgment')
      await run('document.querySelector("[data-support-public-confirm]").click()')
      await click('supportPublicRetry','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-public-result=opened]")'),'F4 retry result')
      assert(counts().copies===1&&counts().opens===2&&opens[1]===destination,'F4 retry copied again or changed destination')
      await click('supportPublicLocalFallback','[role=dialog]')
      await until(()=>run('document.querySelector("[data-support-destination=local]")?.checked'),'F4 local fallback')
      await click('supportReview','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-confirm]")'),'F4 local review restored')
      assert(counts().copies===1&&counts().opens===2,'F4 fallback caused external action')
    }finally{clipboard.writeText=publicClipboard;shell.openExternal=publicOpen}
    console.log('Verified F4 public review, exact clipboard adapter bytes, fixed browser destination, explicit retry and local fallback')
    await click('supportClose','[role=dialog]')
    await until(()=>run('!!document.querySelector("[data-support-page=discard]")'),'support discard confirmation')
    await click('supportKeep','[role=dialog]')
    await until(()=>run('!!document.querySelector("[data-support-review]")'),'support keep draft')
    await click('supportClose','[role=dialog]')
    await click('supportDiscard','[role=dialog]')
    await until(()=>run('!document.querySelector("[role=dialog]")'),'support close')
    await until(async()=>native.getVisible(),'support restores native view')
    assert(liveViews().get(accountId)?.view===native&&(await state()).accounts[accountId].status==='running'&&await native.webContents.executeJavaScript('localStorage.getItem("hub-session")')==='retained','support retained native session')
    const supportLocale=(await state()).locale
    for(const locale of LOCALES){
      await run('window.idleproject.dispatch('+JSON.stringify({type:'prefs/locale',locale})+')')
      await click('supportTitle','header')
      await until(()=>run('!!document.querySelector("[data-support-page=home]")'),'localized support '+locale)
      await run('document.querySelector("[data-support-choice=security]").click()')
      await until(()=>run('!!document.querySelector("[data-support-page=security]")'),'localized security '+locale)
      assert(await run('document.querySelector("[data-support-page=security] h3").textContent')===t(locale,'supportSecurity'),'F5 localized security heading '+locale)
      assert(await run('document.querySelector("[data-support-security-url]").textContent')==='https://github.com/melloxyz/IdleProject/security','F5 localized fixed URL '+locale)
      await click('supportBack','[role=dialog]')
      await until(()=>run('!!document.querySelector("[data-support-page=home]")'),'localized security return '+locale)
      await run('document.querySelector("[data-support-choice=suggestion]").click()')
      await until(()=>run('document.querySelector("#support-summary")?.value===""'),'support draft not persisted')
      await click('supportBack','[role=dialog]')
      await click('supportClose','[role=dialog]')
      await until(()=>run('!document.querySelector("[role=dialog]")'),'support localized close')
    }
    await run('window.idleproject.dispatch('+JSON.stringify({type:'prefs/locale',locale:supportLocale})+')')
    console.log('Verified F3 local support form, default opt-out, sanitized exact previews, saved file equality, clipboard adapter equality, cancellation, discard, four locales and native session retention')
    // F6: exercise the remaining public categories and copy failure through the native adapters.
    for(const [kind,template] of [['suggestion','feature-request.yml'],['other','other-feedback.yml']] as const){
      const originalCopy=clipboard.writeText,originalBrowser=shell.openExternal
      const copied:string[]=[],opened:string[]=[]
      let failCopy=kind==='suggestion'
      try{
        clipboard.writeText=async(text:string)=>{if(failCopy)throw Error('synthetic clipboard failure');copied.push(text)}
        shell.openExternal=async(url:string)=>{opened.push(url)}
        await click('supportTitle','header')
        await until(()=>run('!!document.querySelector("[data-support-page=home]")'),'F6 support home '+kind)
        await run('document.querySelector("[data-support-choice='+kind+']").click()')
        await until(()=>run('!!document.querySelector("#support-summary")'),'F6 support form '+kind)
        assert(await run('document.querySelector("[data-support-destination=local]").checked&&Array.from(document.querySelectorAll("[data-support-opt]")).every(el=>!el.checked)'),'F6 local and optional data defaults '+kind)
        await setSupportField('support-summary','Synthetic F6 '+kind)
        await setSupportField('support-description','Synthetic details password="FAKE_F6_PASSWORD"')
        await run('document.querySelector("[data-support-destination=public]").click()')
        await click('supportReview','[role=dialog]')
        await until(()=>run('!!document.querySelector("[data-support-public-confirm]")'),'F6 public review '+kind)
        const destination='https://github.com/melloxyz/IdleProject/issues/new?template='+template
        const confirm=()=>run('document.querySelector("[data-support-public-confirm]").click()')
        const preview=()=>run('document.querySelector("[data-support-review]").textContent') as Promise<string>
        assert(await run('document.querySelector("[data-support-public-url]").textContent')===destination,'F6 fixed public destination '+kind)
        assert(await run('!document.querySelector("[data-support-public-confirm]").checked'),'F6 consent default '+kind)
        assert(copied.length===0&&opened.length===0,'F6 preview external side effects '+kind)
        assert(!(await preview()).includes('FAKE_F6_PASSWORD'),'F6 sensitive marker in preview '+kind)
        if(failCopy){
          await confirm()
          await click('supportPublicHandoff','[role=dialog]')
          await until(()=>run('!!document.querySelector("[data-support-public-result=copy-failed]")'),'F6 clipboard failure')
          assert(copied.length===0&&opened.length===0,'F6 copy failure opened browser')
          assert(await run('document.querySelector("[data-support-public-confirm]").disabled&&!document.querySelector("[data-support-public-confirm]").checked'),'F6 failed copy consumes approval')
          failCopy=false
          await click('supportBundleAgain','[role=dialog]')
          await until(()=>run('!!document.querySelector("[data-support-public-confirm]")&&!document.querySelector("[data-support-public-confirm]").disabled'),'F6 fresh public review')
          assert(await run('!document.querySelector("[data-support-public-confirm]").checked'),'F6 fresh consent required')
        }
        const reviewed=await preview()
        await confirm()
        await click('supportPublicHandoff','[role=dialog]')
        await until(()=>run('!!document.querySelector("[data-support-public-result=opened]")'),'F6 public handoff '+kind)
        assert(copied.slice().length===1&&copied[0]===reviewed&&opened.slice().length===1&&opened[0]===destination,'F6 exact reviewed bytes and fixed destination '+kind)
        await click('supportPublicLocalFallback','[role=dialog]')
        await until(()=>run('document.querySelector("[data-support-destination=local]")?.checked'),'F6 local fallback '+kind)
        assert(copied.slice().length===1&&opened.slice().length===1,'F6 fallback external side effects '+kind)
        await click('supportBack','[role=dialog]')
        await until(()=>run('!!document.querySelector("[data-support-page=discard]")'),'F6 discard confirmation '+kind)
        await click('supportDiscard','[role=dialog]')
        await until(()=>run('!document.querySelector("[role=dialog]")'),'F6 support closed '+kind)
      }finally{clipboard.writeText=originalCopy;shell.openExternal=originalBrowser}
      await until(async()=>native.getVisible(),'F6 native view restored '+kind)
      assert(liveViews().get(accountId)?.view===native&&await native.webContents.executeJavaScript('localStorage.getItem("hub-session")')==='retained','F6 retained session '+kind)
    }
    console.log('Verified F6 remaining public categories, clipboard failure, renewed consent, local fallback and native session retention')

    // F6: keyboard, accessible field/status contracts, minimum window and contextual report.
    const supportBounds=win.getBounds(),supportTheme=(await state()).theme
    const key=async(keyCode:string,modifiers:Electron.KeyboardInputEvent['modifiers']=[])=>{
      wc.sendInputEvent({type:'keyDown',keyCode,modifiers})
      wc.sendInputEvent({type:'keyUp',keyCode,modifiers})
      await wait(100)
    }
    try{
      if(!win.isVisible())win.show()
      win.focus();wc.focus()
      win.setSize(1024,700)
      await until(()=>run('innerWidth<=1024&&innerHeight<=700'),'F6 minimum window')
      for(const theme of ['dark','light'] as const){
        await run('window.idleproject.dispatch('+JSON.stringify({type:'prefs/theme',theme})+')')
        await until(async()=>(await state()).theme===theme&&await run('document.documentElement.classList.contains("light")==='+String(theme==='light')),'F6 support theme '+theme)
        const label=JSON.stringify(t((await state()).locale,'supportTitle'))
        const trigger='[...document.querySelectorAll("header button")].find(e=>e.getAttribute("aria-label")==='+label+')'
        assert(await run('(()=>{const e='+trigger+';if(!e)return false;e.focus();return document.activeElement===e})()'),'F6 keyboard support trigger '+theme)
        await key('Enter')
        await until(()=>run('!!document.querySelector("[data-support-page=home]")'),'F6 keyboard opens support '+theme)
        await until(()=>run('document.querySelector("[role=dialog]").contains(document.activeElement)'),'F6 modal initial focus '+theme)
        const focusInDialog=()=>run('document.querySelector("[role=dialog]").contains(document.activeElement)')
        for(let i=0;i<8;i++){await key('Tab');assert(await focusInDialog(),'F6 Tab escaped modal '+theme)}
        for(let i=0;i<8;i++){await key('Tab',['shift']);assert(await focusInDialog(),'F6 Shift+Tab escaped modal '+theme)}
        await run('document.querySelector("[data-support-choice=bug]").focus()')
        await key('Space')
        await until(()=>run('!!document.querySelector("[data-support-page=form]")'),'F6 keyboard opens bug form '+theme)
        await until(()=>run('document.activeElement===document.querySelector("[data-support-page=form] h3")'),'F6 page heading focus '+theme)
        assert(await run('(()=>{const s=document.querySelector("#support-summary"),d=document.querySelector("#support-description");return s.required&&d.required&&s.labels.length>0&&d.labels.length>0&&s.labels[0].textContent.trim()&&d.labels[0].textContent.trim()})()'),'F6 accessible required labels '+theme)
        await click('supportReview','[role=dialog]')
        await until(()=>run('!!document.querySelector("#support-validation[role=alert]")'),'F6 validation announcement '+theme)
        assert(await run('["summary","description"].every(k=>{const e=document.getElementById("support-"+k);return e.getAttribute("aria-invalid")==="true"&&e.getAttribute("aria-describedby")==="support-validation"})'),'F6 field error association '+theme)
        await setSupportField('support-summary','Synthetic accessibility '+theme)
        await setSupportField('support-description','A'.repeat(1800)+' multilingual synthetic report')
        await click('supportReview','[role=dialog]')
        await until(()=>run('!!document.querySelector("[data-support-review]")'),'F6 long report review '+theme)
        assert(await run('(()=>{const d=document.querySelector("[role=dialog]"),r=d.getBoundingClientRect(),p=d.querySelector("[data-support-review]"),s=d.querySelector("[data-support-page]");return r.width<=innerWidth+1&&r.height<=innerHeight+1&&p.scrollWidth<=p.clientWidth+1&&s.scrollWidth<=s.clientWidth+1&&p.tabIndex===0})()'),'F6 minimum-window layout and readable report '+theme)
        await run('document.querySelector("[data-support-confirm]").focus()')
        await key('Space')
        await until(()=>run('document.querySelector("[data-support-confirm]").checked'),'F6 keyboard consent '+theme)
        await key('Escape')
        await until(()=>run('!!document.querySelector("[data-support-page=discard]")'),'F6 Escape prompts discard '+theme)
        await click('supportDiscard','[role=dialog]')
        await until(()=>run('!document.querySelector("[role=dialog]")'),'F6 keyboard flow closed '+theme)
        await until(()=>run('document.activeElement==='+trigger),'F6 restores trigger focus '+theme)
      }
    }finally{
      win.setBounds(supportBounds)
      await run('window.idleproject.dispatch('+JSON.stringify({type:'prefs/theme',theme:supportTheme})+')')
    }
    await run('window.idleproject.reportRuntimeIssue("renderer-operation")')
    await until(()=>run('!!document.querySelector("footer button[role=status]")'),'F6 synthetic contextual diagnostic')
    await wait(100)
    const observedAfter=Date.now()
    const contextualTrigger='[...document.querySelectorAll("footer button")].find(e=>e.title==='+JSON.stringify(t((await state()).locale,'supportBug'))+')'
    assert(await run('(()=>{const e='+contextualTrigger+';if(!e)return false;e.focus();return document.activeElement===e})()'),'F6 contextual trigger focus')
    await click('supportBug','footer')
    await until(()=>run('!!document.querySelector("[data-support-opt=context]")'),'F6 contextual form')
    assert(await run('document.querySelector("[data-support-page=form]").textContent.includes("CORE-008")&&!document.querySelector("[data-support-opt=context]").checked'),'F6 context visible but opt-in')
    await setSupportField('support-summary','Synthetic contextual issue')
    await setSupportField('support-description','F6 contextual recovery')
    await run('(()=>{const el=document.querySelector("#support-format");Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(el,"json");el.dispatchEvent(new Event("change",{bubbles:true}))})()')
    await click('supportReview','[role=dialog]')
    await until(()=>run('!!document.querySelector("[data-support-review]")'),'F6 contextual opt-out preview')
    assert(!('context' in JSON.parse(await run('document.querySelector("[data-support-review]").textContent'))),'F6 context leaked without opt-in')
    await click('supportEdit','[role=dialog]')
    await until(()=>run('!!document.querySelector("[data-support-opt=context]")'),'F6 edit contextual report')
    await run('document.querySelector("[data-support-opt=context]").click()')
    await click('supportReview','[role=dialog]')
    await until(()=>run('!!document.querySelector("[data-support-review]")'),'F6 contextual opt-in preview')
    const context=JSON.parse(await run('document.querySelector("[data-support-review]").textContent')).context
    assert(context?.id==='CORE-008'&&Object.keys(context).length===2&&Date.parse(context.observedAt)>=observedAfter&&Date.parse(context.observedAt)<=Date.now(),'F6 contextual observation time and closed projection')
    await click('supportClose','[role=dialog]')
    await until(()=>run('!!document.querySelector("[data-support-page=discard]")'),'F6 contextual discard')
    await click('supportDiscard','[role=dialog]')
    await until(()=>run('!document.querySelector("[role=dialog]")'),'F6 contextual closed')
    await until(()=>run('document.activeElement==='+contextualTrigger),'F6 restores contextual trigger focus')
    await run('document.querySelector("footer button[role=status]")?.click()')
    await until(async()=>native.getVisible(),'F6 native view restored after contextual report')
    assert(liveViews().get(accountId)?.view===native&&await native.webContents.executeJavaScript('localStorage.getItem("hub-session")')==='retained','F6 contextual report retains session')
    console.log('Verified F6 support keyboard, focus, required labels, error announcements, minimum window, light/dark and contextual opt-in projection')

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
    let errorMessage=''
    dialog.showErrorBox=(_title,message)=>{errors++;errorMessage=message}
    await click('importWorkspace','[role=dialog]')
    await until(async()=>errors===1,'invalid import rejected')
    assert(errorMessage===t((await state()).locale,'runtimeWorkspaceImportFailed')+' (DATA-002)','localized import diagnostic missing')
    // The sustained Companion verification variant exits this fixture earlier.
    // Assert the diagnostic where the import is actually attempted, not in the shared security fixture.
    await flushDiagnostics()
    const importDiagnostics=(await readFile(join(app.getPath('userData'),'diagnostics','events.jsonl'),'utf8')).trim().split('\n').map(line=>JSON.parse(line))
    assert(importDiagnostics.some(entry=>entry.event==='workspace-import-failed'&&entry.diagnosticId==='DATA-002'&&entry.severity==='warning'),'missing persisted import diagnostic')
    console.log('Verified F1 localized import failure and persisted DATA-002 diagnostic')
    assert((await state()).accounts[accountId]?.status==='running','invalid import modified workspace')
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[exported]})
    dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})
    await click('importWorkspace','[role=dialog]')
    await until(async()=> (await state()).accounts[accountId]?.status==='closed' && !liveViews().has(accountId),'valid import closed account')
    await click('themeDark','[role=dialog]')
    await until(async()=> (await state()).theme==='dark','restore theme')
    await click('save','[role=dialog]')
    await until(()=>run('!document.querySelector("[role=dialog]")'),'settings close')
    // Exercise actual tab X, cancel, confirm, native session disposal and fresh identity.
    await run('window.idleproject.dispatch('+JSON.stringify({type:'account/setStatus',id:accountId,status:'running'})+')')
    await until(async()=>liveViews().get(accountId)?.view.webContents.getURL()===url&&!liveViews().get(accountId)?.view.webContents.isLoadingMainFrame(),'restart removal fixture')
    const removing=liveViews().get(accountId)!.view.webContents
    const removedSession=removing.session
    await removing.executeJavaScript('localStorage.setItem("removal-test","old");document.cookie="removeFixture=old; path=/"')
    assert((await removedSession.cookies.get({url,name:'removeFixture'})).length===1,'seed removal cookie')
    await click('closeTab','header')
    await until(()=>run('Boolean(document.querySelector("[role=dialog]"))'),'remove game confirmation')
    await click('cancel','[role=dialog]')
    await until(()=>run('!document.querySelector("[role=dialog]")'),'cancel removal')
    assert((await state()).accounts[accountId]?.status==='running'&&!removing.isDestroyed(),'cancel removed account')
    await click('closeTab','header')
    await click('removeGameTab','[role=dialog]')
    await until(async()=>!(await state()).tabs.some(t=>t.id===tabId)&&!(await state()).accounts[accountId]&&!liveViews().has(accountId)&&await run('!document.querySelector("[role=dialog]")'),'confirmed removal and cleanup')
    assert(removing.isDestroyed(),'removed renderer remains alive')
    assert((await removedSession.cookies.get({url,name:'removeFixture'})).length===0,'removed session cookie retained')
    const probe=new BrowserWindow({show:false,webPreferences:{session:removedSession,sandbox:true,contextIsolation:true,nodeIntegration:false}})
    try{await probe.loadURL(url);assert(await probe.webContents.executeJavaScript('localStorage.getItem("removal-test")===null'),'removed partition retained localStorage')}
    finally{probe.destroy()}
    await clickHub('manual')
    await fill(0,'E2E Fresh');await fill(1,url);await click('create','[role=dialog]')
    await until(async()=> (await state()).tabs.some(t=>t.name==='E2E Fresh'),'fresh game')
    const freshTab=(await state()).tabs.find(t=>t.name==='E2E Fresh')!.id
    await click('addAccount','aside')
    await fill(0,'Fresh Player');await click('create','[role=dialog]')
    await until(async()=>Object.values((await state()).accounts).some(a=>a.name==='Fresh Player'),'fresh account')
    const fresh=Object.values((await state()).accounts).find(a=>a.name==='Fresh Player')!
    assert(fresh.id!==accountId&&freshTab!==tabId&&fresh.muted,'fresh account identity/default')
    await click('startAccount','main')
    await until(async()=>liveViews().get(fresh.id)?.view.webContents.getURL()===url&&!liveViews().get(fresh.id)?.view.webContents.isLoadingMainFrame(),'fresh account started')
    const freshContents=liveViews().get(fresh.id)!.view.webContents
    assert(await freshContents.executeJavaScript('localStorage.getItem("removal-test")===null&&!document.cookie.includes("removeFixture")'),'fresh account inherited deleted session')
    await run('window.idleproject.dispatch('+JSON.stringify({type:'tab/delete',id:freshTab,wipeAccounts:true})+')')
    console.log('Verified default muted native account, red/green icons, confirmed tab deletion, cancellation, cookie cleanup and fresh isolated account')
    console.log('Verified UI E2E: version, invalid URL, create game/account, start, layout, theme, export, invalid/valid import, settings close')
  } finally {
    dialog.showSaveDialog=originalSave;dialog.showOpenDialog=originalOpen;dialog.showMessageBox=originalMessage;dialog.showErrorBox=originalError
    server.closeAllConnections();server.close()
  }
}
