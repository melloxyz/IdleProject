// Test-only harness: actual trusted application shell, synthetic isolated profile.
import assert from 'node:assert/strict'
import {app} from 'electron'
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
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
  await until(()=>run(()=>!!document.querySelector('#games-hub')&&document.querySelector('.di1-status')?.textContent==='Off'),'actual dev shell and inactive toolbar')
  win.showInactive()
  console.log('DI1 APP: real Games Hub and toolbar mounted')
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
  console.log('DI1 APP PASS: real Hub, controls, modal, menu, shortcuts and no unintended workspace mutation in disposable fixture')
}
