// Test-only observation of the actual ordinary shell; no real profile or game.
import assert from 'node:assert/strict'
import {app} from 'electron'
import {basename} from 'node:path'
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
export async function verifyOrdinaryShell(win){
  if(app.isPackaged||process.env.IDLEPROJECT_DI1_FIXTURE!=='1'||process.env.IDLEPROJECT_VERIFY_RESULT!=='1'||process.env.IDLEPROJECT_UI_INSPECTOR!=='1'||!/^idleproject-di1-[A-Za-z0-9]{6}$/.test(basename(process.env.PORTABLE_EXECUTABLE_DIR??''))||!app.getPath('userData').includes('idleproject-di1-'))throw Error('Not an isolated ordinary fixture')
  const wc=win.webContents
  const state=()=>wc.executeJavaScript(`({
    hub:!!document.querySelector('#games-hub'),
    markers:!!document.querySelector('[data-di1-tool],[data-di1-stage],[data-di1-native-frame],[data-di1-stage-header],[data-di2-source],.di1-dock,.di3-panel'),
    inspecting:document.documentElement.classList.contains('di1-inspecting'),
    moduleLoaded:performance.getEntriesByType('resource').some(e=>/devtools\\/ui-inspector|di1-vite-cache/.test(e.name)),
    boundary:!!document.querySelector('main[role=alert]'),
    protocol:location.protocol
  })`)
  let current
  for(let i=0;i<100;i++){
    current=await state()
    if(current.hub)break
    await wait(100)
  }
  assert(current?.hub,'Ordinary Games Hub did not mount; boundary='+current?.boundary)
  assert(!current.markers&&!current.inspecting&&!current.moduleLoaded,'Inspector leaked into ordinary shell')
  const protocol=process.env.ELECTRON_RENDERER_URL?'http:':'file:'
  assert.equal(current.protocol,protocol)
  wc.sendInputEvent({type:'keyDown',keyCode:'U',modifiers:['control','shift']})
  wc.sendInputEvent({type:'keyUp',keyCode:'U',modifiers:['control','shift']})
  await wait(200)
  current=await state()
  assert(current.hub&&!current.markers&&!current.inspecting&&!current.moduleLoaded)
  console.log('DI4 ORDINARY PASS: '+protocol+' shell, hostile flag, no Inspector modules/markers/shortcut activation')
}
