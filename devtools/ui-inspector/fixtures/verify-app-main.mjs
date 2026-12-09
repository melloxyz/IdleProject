// Test-only harness: actual trusted application shell, synthetic isolated profile.
import assert from 'node:assert/strict'
import {app} from 'electron'
import {readFileSync} from 'node:fs'
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const mainNavigations=new WeakMap()
export function observeFixtureNavigation(contents){
  mainNavigations.set(contents,0)
  contents.on('did-start-navigation',details=>{
    if(details.isMainFrame&&!details.isSameDocument)mainNavigations.set(contents,mainNavigations.get(contents)+1)
  })
}
export async function verifyAppInspector(win) {
  if(app.isPackaged||process.env.IDLEPROJECT_DI1_FIXTURE!=='1'||process.env.IDLEPROJECT_VERIFY_RESULT!=='1'||!app.getPath('userData').includes('idleproject-di1-'))throw Error('Not an isolated DI1 fixture')
  const wc=win.webContents
  const run=(fn,...args)=>wc.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')')
  const until=async(fn,label)=>{
    for(let i=0;i<100;i++){if(await fn())return;await wait(100)}
    throw Error('DI1 application: '+label)
  }
  const tool=label=>run(label=>[...document.querySelectorAll('.di1-toolbar button')].find(b=>b.textContent===label).click(),label)
  const expectCount=n=>until(()=>run(n=>document.querySelectorAll('.di1-selected').length===n,n),'selected '+n)
  const key=(name,mods=[])=>{wc.sendInputEvent({type:'keyDown',keyCode:name,modifiers:mods});wc.sendInputEvent({type:'keyUp',keyCode:name,modifiers:mods})}
  const click=async selector=>{
    const p=await run(selector=>{const e=document.querySelector(selector);const b=e.getBoundingClientRect();return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}},selector)
    for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,...p,button:'left',clickCount:1})
  }
  try{await until(()=>run(()=>!!document.querySelector('#games-hub')&&document.querySelector('.di1-status')?.textContent==='Off'),'actual dev shell and inactive toolbar')}catch(error){console.error('DI2 isolated shell state',await run(()=>({ready:document.readyState,rootChildren:document.getElementById('root')?.childElementCount??null,toolbar:!!document.querySelector('.di1-toolbar'),hub:!!document.querySelector('#games-hub'),runtimeBoundary:!!document.querySelector('main[role=alert]')})));throw error}
  win.showInactive()
  console.log('DI1 APP: real Games Hub and toolbar mounted')
  for(const theme of ['light','dark']){
    await run(theme=>window.idleproject.dispatch({type:'prefs/theme',theme}),theme)
    await until(()=>run(theme=>{
      const root=document.documentElement,dock=document.querySelector('.di1-dock')
      const expected=theme==='light'?'rgb(255, 255, 255)':'rgb(26, 26, 26)'
      return root.dataset.theme==='mobbin-'+theme&&getComputedStyle(dock).backgroundColor===expected
    },theme),'DI2 dock inherits '+theme+' theme')
  }
  assert(await run(()=>document.querySelector('.di1-dock').dataset.corner==='bottom-right'))
  await tool('Select')
  await click('#games-hub input')
  await expectCount(1)
  assert(await run(()=>document.activeElement!==document.querySelector('#games-hub input')),'selection must not focus the search input')
  await tool('Clear');await expectCount(0)
  // Select the actual support trigger via DOM event at its center (toolbar is movable).
  await tool('Move')
  await click('#support-trigger')
  await expectCount(1)
  assert(await run(()=>!document.querySelector('[role=dialog]')),'selection opened support unexpectedly')
  key('Escape')
  await until(()=>run(()=>document.querySelector('.di1-status').textContent==='Off'),'selection off')
  await run(()=>document.querySelector('#support-trigger').click())
  await until(()=>run(()=>!!document.querySelector('[role=dialog]')),'actual HeroUI modal opened')
  key('U',['control','shift'])
  await until(()=>run(()=>document.querySelector('.di1-status').textContent.startsWith('single')),'shortcut in modal')
  await click('[role=dialog] h2')
  await expectCount(1)
  key('Escape')
  await until(()=>run(()=>document.querySelector('.di1-status').textContent==='Off'),'Escape cancels inspector')
  assert(await run(()=>!!document.querySelector('[role=dialog]')),'Escape closed actual modal')
  key('Escape')
  await until(()=>run(()=>!document.querySelector('[role=dialog]')),'normal Escape restored')
  assert(await run(()=>document.querySelectorAll('[data-di1-stage]').length===1),'real stage boundary missing')
  // Create only an archived synthetic tab in the disposable verification profile.
  await run(async()=>{const s=await window.idleproject.dispatch({type:'tab/create',name:'DI1 synthetic archived tab',baseUrl:'http://127.0.0.1:1/'});await window.idleproject.dispatch({type:'tab/close',id:s.activeTabId})})
  await until(()=>run(()=>[...document.querySelectorAll('header button[aria-label="Fechadas recentemente"],header button[aria-label="Recently closed"]')].some(b=>!b.disabled&&b.getAttribute('aria-disabled')!=='true')),'archive trigger enabled')
  const archiveSelector='header button[aria-label="Fechadas recentemente"],header button[aria-label="Recently closed"]'
  // Use real keyboard focus and trigger semantics, not synthetic click().
  await run(selector=>document.querySelector(selector).focus(),archiveSelector)
  key('Enter')
  await until(()=>run(()=>!!document.querySelector('[role=menuitem]')),'baseline menu open')
  key('Escape')
  await until(()=>run(()=>!document.querySelector('[role=menuitem]')),'baseline normal Escape closes menu')
  await run(selector=>document.querySelector(selector).focus(),archiveSelector)
  key('Enter')
  await until(()=>run(()=>!!document.querySelector('[role=menuitem]')),'actual HeroUI menu open')
  key('U',['control','shift'])
  await until(()=>run(()=>document.querySelector('.di1-status').textContent.startsWith('single')),'shortcut in menu')
  await click('[role=menuitem]')
  await expectCount(1)
  assert(await run(async()=>{const s=await window.idleproject.getState();return s.tabs.some(t=>t.name==='DI1 synthetic archived tab'&&t.archived)}),'selection unexpectedly reopened tab')
  key('Escape')
  await until(()=>run(()=>document.querySelector('.di1-status').textContent==='Off'),'Escape exits in menu')
  assert(await run(()=>!!document.querySelector('[role=menuitem]')),'Escape closed menu while selecting')
  key('Escape')
  await until(()=>run(()=>!document.querySelector('[role=menuitem]')),'normal Escape closes menu')
  // Verify a known intrinsic node against its original source, not React internals.
  const marker=await run(()=>document.querySelector('button.hub-tab')?.getAttribute('data-di2-source'))
  assert.match(marker,/^src\/renderer\/src\/components\/Chrome\.tsx:\d+:\d+$/)
  const [file,line,column]=marker.split(':')
  const sourceLine=readFileSync(file,'utf8').split(/\r?\n/)[Number(line)-1]
  assert(sourceLine.slice(Number(column)-1).startsWith('<button')&&sourceLine.includes('hub-tab'))
  await run(()=>document.querySelector('button.hub-tab').focus())
  key('U',['control','shift'])
  key('Enter')
  await expectCount(1)
  await tool('Details')
  await until(()=>run(marker=>{
    const panel=document.querySelector('.di2-panel')
    return !panel.hidden&&panel.textContent.includes('Direct JSX')&&panel.textContent.includes(marker)&&panel.textContent.includes('0.4.31')
  },marker),'DI2 actual source and build context')
  const labelMarker=await run(()=>document.querySelector('button.hub-tab .chrome-tab-label')?.getAttribute('data-di2-source'))
  assert.match(labelMarker,/^src\/renderer\/src\/components\/Chrome\.tsx:\d+:\d+$/)
  await tool('Child')
  await until(()=>run(()=>!document.querySelector('.di2-panel').hidden&&document.querySelector('.di2-panel').textContent.includes('Direct JSX')),'real nested tab surface')
  await tool('Next sibling')
  await until(()=>run(labelMarker=>document.querySelector('.di2-panel').textContent.includes(labelMarker),labelMarker),'specific nested Games Hub label source')
  await tool('Child')
  await until(()=>run(()=>document.querySelector('.di2-panel').textContent.includes('Ancestor context (not exact)')),'nested third-party icon source context')
  console.log('DI2 DOCK APP PASS: light/dark theme tokens, default corner, real nested tab label and icon')
  key('Escape')
  await until(()=>run(()=>document.querySelector('.di2-panel').hidden&&document.querySelector('.di2-properties').childElementCount===0),'DI2 cleared')
  console.log('DI2 APP PASS: actual Chrome JSX anchor matches original source, selected metadata and build context')
  assert.equal(mainNavigations.get(wc),1,'cold-start fixture must not reload the main shell')
  console.log('DI2 COLD START PASS: one main-frame navigation; no optimizer-induced reload')
  console.log('DI1 APP PASS: real Hub, controls, modal, menu, shortcuts and no unintended workspace mutation in disposable fixture')
}
