/* global require, process, console, setTimeout */
'use strict'
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Stock Electron launches this standalone CommonJS entry point.
const {app,BrowserWindow,session}=require('electron')
// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS reader entry point.
const fs=require('node:fs'), path=require('node:path')
const env=process.env
const distribution=(env.GITHUB_WORKFLOW==='Build distribution'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_REF==='refs/heads/feat/as4-distribution-security')||(env.GITHUB_WORKFLOW==='Release'&&['push','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)&&/^refs\/tags\/v\d+\.\d+\.\d+$/.test(env.GITHUB_REF))
const linux=process.platform==='linux'&&env.RUNNER_OS==='Linux'&&(distribution||(env.GITHUB_WORKFLOW==='Historical Linux storage feasibility'&&env.GITHUB_EVENT_NAME==='pull_request'&&env.GITHUB_HEAD_REF==='feat/as4-distribution-security'))
const mac=process.platform==='darwin'&&env.RUNNER_OS==='macOS'&&(distribution||(env.GITHUB_WORKFLOW==='Historical macOS storage feasibility'&&env.GITHUB_EVENT_NAME==='pull_request'&&env.GITHUB_HEAD_REF==='feat/as4-distribution-security'))&&['x64','arm64'].includes(process.arch)&&env.RUNNER_ARCH===process.arch.toUpperCase()
if((!mac&&((process.platform!=='win32'&&!linux)||process.arch!=='x64'))||env.GITHUB_ACTIONS!=='true'||env.RUNNER_ENVIRONMENT!=='github-hosted'||env.GITHUB_REPOSITORY!=='melloxyz/IdleProject')throw Error('Hosted native reader only')
const equalPath=(a,b)=>linux||mac?a===b:a.toLowerCase()===b.toLowerCase()
const runnerTemp=fs.realpathSync(env.RUNNER_TEMP)
const config=fs.realpathSync(process.argv[2])
const fixture=path.dirname(config)
if(path.basename(fixture)!=='fixture'||!/^ipu-[a-f0-9]{8}$/.test(path.basename(path.dirname(fixture)))||!equalPath(path.dirname(path.dirname(fixture)),runnerTemp)||!/^audit-(empty-[AC]|check-B)-reader-config\.json$/.test(path.basename(config)))throw Error('Invalid disposable configuration path')
const {root,origin,partition,report,electronVersion}=JSON.parse(fs.readFileSync(config,'utf8').replace(/^\uFEFF/,''))
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const copy=fs.realpathSync(root)
const expectedReport=path.join(fixture,path.basename(config).replace('-reader-config.json','.json'))
if(process.versions.electron!==electronVersion||!/^ipd-[a-f0-9]{8}$/.test(path.basename(copy))||!equalPath(path.dirname(copy),runnerTemp)||!fs.statSync(copy).isDirectory()||!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/$/.test(origin)||!uuid.test(partition)||!equalPath(path.resolve(report),expectedReport)||fs.existsSync(report))throw Error('Invalid disposable reader invocation')
if(linux||mac)app.setName('IdleProject')
app.setPath('userData',copy)
app.setPath('sessionData',copy)
app.on('window-all-closed',()=>{})
async function run(){
 const ses=session.fromPartition('persist:idleproject-account-'+partition)
 const win=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false}})
 try{
  await win.loadURL(origin)
  const end=Date.now()+20000
  while(!fs.existsSync(report)&&Date.now()<end)await new Promise(r=>setTimeout(r,100))
  if(!fs.existsSync(report))throw Error('No independent probe result')
  const r=JSON.parse(fs.readFileSync(report,'utf8'))
  if(r.ok!==true||r.storage!==true||r.cookie!==true)throw Error('Independent probe did not pass')
  console.log('Independent copied partition PASS')
 }finally{win.destroy()}
}
app.whenReady().then(run).then(()=>app.exit(0),()=>app.exit(1))
