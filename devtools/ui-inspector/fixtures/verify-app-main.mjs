// Test-only harness: actual trusted application shell, synthetic isolated profile.
import assert from 'node:assert/strict'
import {app} from 'electron'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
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
  await tool('Auto note')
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
  await until(()=>run((marker,version)=>{
    const panel=document.querySelector('.di2-panel')
    return !panel.hidden&&panel.textContent.includes('Direct JSX')&&panel.textContent.includes(marker)&&panel.textContent.includes(version)
  },marker,app.getVersion()),'DI2 actual source and build context')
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

  // Verify real app metadata is captured, not an invented selector or synthetic registry.
  await run(()=>document.querySelector('button.hub-tab').focus())
  key('U',['control','shift']);key('Enter')
  await expectCount(1)
  await tool('Details')
  await until(()=>run(()=>!document.querySelector('.di2-panel').hidden&&!document.querySelector('[aria-label="Annotate selected target"]').disabled),'DI3 actual target')
  await run(()=>document.querySelector('[aria-label="Annotate selected target"]').click())
  await until(()=>run(()=>!!document.querySelector('[aria-label="Requested change"]')),'DI3 actual editor')
  await run(()=>{const t=document.querySelector('[aria-label="Note title"]');t.value='Hub control';t.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[aria-label="Requested change"]').focus()})
  await wc.insertText('Synthetic UI review note')
  await until(()=>run(()=>document.querySelector('[aria-label="Requested change"]').value==='Synthetic UI review note'),'DI3 actual text')
  const noteTool=label=>run(label=>[...document.querySelectorAll('.di3-panel button')].find(b=>b.textContent===label).click(),label)
  await noteTool('Save note')
  await until(()=>run(()=>document.querySelectorAll('.di3-note').length===1),'DI3 saved actual note')
  await noteTool('Review export')

  async function verifyReviewedDownload(expected,extension){
    const destination=join(app.getPath('userData'),'di3-fixture-review.'+extension)
    let listener,timer
    const done=new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('DI3 reviewed download not completed')),5000)
      listener=(_event,item,contents)=>{
        if(contents!==wc||!item.getURL().startsWith('blob:'))return
        if(item.getFilename()!=='idleproject-ui-review.'+extension){item.cancel();reject(Error('DI3 unexpected download name'));return}
        item.setSavePath(destination)
        item.once('done',(_event,state)=>state==='completed'?resolve():reject(Error('DI3 download '+state)))
      }
      wc.session.on('will-download',listener)
    })
    try{await noteTool('Save reviewed file');await done;assert.equal(readFileSync(destination,'utf8'),expected)}
    finally{clearTimeout(timer);wc.session.removeListener('will-download',listener)}
  }
  const md=await run(()=>document.querySelector('[aria-label="Reviewed export"]').value)
  await verifyReviewedDownload(md,'md')

  await run(()=>{const f=document.querySelector('[aria-label="Export format"]');f.value='json';f.dispatchEvent(new Event('change',{bubbles:true}))})
  const json=await run(()=>document.querySelector('[aria-label="Reviewed export"]').value)
  const session=JSON.parse(json)
  assert.equal(session.notes[0].targets[0].source.descriptor.anchor,marker)
  assert.equal(session.notes[0].targets[0].context.build.version,app.getVersion())
  assert.equal(session.notes[0].targets[0].source.provenance,'direct')
  assert.equal(session.notes[0].note,'Synthetic UI review note')

  await verifyReviewedDownload(json,'json')
  // Fixture adapter verifies exact copy and the fallback without touching the user's OS clipboard.
  await run(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__di3FixtureCopy=text}}}))
  try{
    await noteTool('Copy reviewed')
    await until(()=>run(json=>window.__di3FixtureCopy===json,json),'DI3 copy exact reviewed bytes')
    await run(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('fixture denied')}}}))
    await noteTool('Copy reviewed')
    await until(()=>run(()=>{const p=document.querySelector('[aria-label="Reviewed export"]');return document.activeElement===p&&p.selectionStart===0&&p.selectionEnd===p.value.length}),'DI3 clipboard fallback')
  }finally{await run(()=>{delete navigator.clipboard;delete window.__di3FixtureCopy})}
  await noteTool('Back to notes')
  await noteTool('Open session')
  const saved=readFileSync(join(app.getPath('userData'),'di3-fixture-review.json'),'utf8')
  await run(saved=>{
    const file=new File([saved],'review.json',{type:'application/json'}),dt=new DataTransfer()
    dt.items.add(file);const input=document.querySelector('[aria-label="Open session JSON"]');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}))
  },saved)
  await until(()=>run(saved=>document.querySelector('[aria-label="Imported session preview"]')?.value===saved,saved),'DI3 reopen saved file')
  await noteTool('Replace session');await noteTool('Confirm')
  await until(()=>run(()=>document.querySelector('.di3-note-state')?.textContent==='Historical snapshot'),'DI3 historical reopened')
  console.log('DI3 EXCHANGE PASS: actual saved Markdown/JSON byte equality, reopened JSON, exact-copy adapter and denied clipboard fallback')
  await noteTool('Close')
  key('Escape')
  await until(()=>run(()=>document.querySelector('.di1-status').textContent==='Off'&&document.querySelector('.di3-count').textContent==='1 notes'),'DI3 preserved after exit')
  console.log('DI3 APP PASS: actual JSX source snapshot, note editor, JSON review, retained notes')


  // Quick note path on the real shell, with exact source locator in compact export.
  await tool('Auto note')
  await run(()=>document.querySelector('button.hub-tab').focus())
  key('U',['control','shift']);key('Enter')
  await until(()=>run(()=>!document.querySelector('.di3-panel').hidden&&document.querySelector('.di3-panel[role=dialog]')&&document.activeElement?.getAttribute('aria-label')==='Requested change'),'DI3 actual quick editor')
  await wc.insertText('Compact synthetic note')
  await noteTool('Save note')
  await until(()=>run(()=>document.querySelectorAll('.di3-note').length===2),'DI3 actual quick saved')
  await noteTool('Review export')
  const compact=await run(()=>document.querySelector('[aria-label="Reviewed export"]').value)
  assert.equal(await run(()=>document.querySelector('[aria-label="Export format"]').value),'compact')
  assert(compact.includes(marker)&&compact.includes('Locator (relative, not unique):')&&compact.includes('Compact synthetic note'))
  assert(!compact.includes('"styles"')&&!compact.includes('"hierarchy"'))
  await run(()=>{const f=document.querySelector('[aria-label="Export format"]');f.value='markdown';f.dispatchEvent(new Event('change',{bubbles:true}))})
  const detailed=await run(()=>document.querySelector('[aria-label="Reviewed export"]').value)
  assert(detailed.includes('"styles"')&&detailed.includes(marker)&&compact.length<detailed.length/2)
  await noteTool('Back to notes');await noteTool('Close');key('Escape')
  await until(()=>run(()=>document.querySelector('.di1-status').textContent==='Off'),'DI3 quick actual exit')
  console.log('DI3 COMPACT APP PASS: automatic note, exact JSX anchor and relative locator; compact/detailed bytes '+compact.length+'/'+detailed.length)

  assert.equal(mainNavigations.get(wc),1,'cold-start fixture must not reload the main shell')
  console.log('DI2 COLD START PASS: one main-frame navigation; no optimizer-induced reload')
  console.log('DI1 APP PASS: real Hub, controls, modal, menu, shortcuts and no unintended workspace mutation in disposable fixture')
}
