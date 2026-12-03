import { app, dialog, type BrowserWindow } from 'electron'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { t, type MessageKey } from '@shared/i18n'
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
  const fill = async (index: number, value: string) => {
    await until(()=>run('(()=>{const el=document.querySelectorAll("[role=dialog] input")[ '+index+' ];if(!el)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,'+JSON.stringify(value)+');el.dispatchEvent(new Event("input",{bubbles:true}));return true})()'),'input '+index)
  }
  const server=createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>UI fixture</title><p>Game fixture</p>')})
  const originalSave=dialog.showSaveDialog, originalOpen=dialog.showOpenDialog, originalMessage=dialog.showMessageBox, originalError=dialog.showErrorBox
  try {
    server.listen(0,'127.0.0.1');await once(server,'listening')
    const address=server.address();assert(address&&typeof address!=='string','fixture address')
    const url='http://127.0.0.1:'+address.port+'/'
    await until(()=>run('Boolean(document.querySelector("footer") && document.querySelector("[role=dialog] input"))'),'initial dialog')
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
