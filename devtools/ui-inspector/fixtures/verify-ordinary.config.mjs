// Test-only ordinary renderer configuration: no Inspector imports or transforms.
import {basename,resolve} from 'node:path'
import {realpathSync} from 'node:fs'
import {normalizePath} from 'vite'
import {defineConfig} from 'electron-vite'
import base from '../../../electron.vite.config.ts'
import {assertFreshProfile} from '../launch-policy.mjs'
export default defineConfig(({command,mode})=>{
  if(process.platform!=='win32'||process.env.IDLEPROJECT_DI1_FIXTURE!=='1'||process.env.IDLEPROJECT_VERIFY_RESULT!=='1'||process.env.IDLEPROJECT_UI_INSPECTOR!=='1')throw Error('DI4 ordinary runtime fixture only')
  if(!((command==='serve'&&mode==='development')||(command==='build'&&mode==='production')))throw Error('DI4 fixture mode')
  assertFreshProfile(process.env.PORTABLE_EXECUTABLE_DIR)
  const entry=normalizePath(resolve('src/main/index.ts'))
  const anchor='        await verifyUi(mainWindow,(id,contents)=>extensionCenter?.verificationCompanion(id,contents),()=>extensionCenter?.verificationEnableLive(),startMetricsScheduler)'
  return {...base,renderer:{...base.renderer,
    cacheDir:resolve('out',basename(process.env.PORTABLE_EXECUTABLE_DIR)+'-vite-cache'),
    server:{host:'127.0.0.1',port:5190,strictPort:false,fs:{allow:[resolve('.'),realpathSync(resolve('node_modules'))]}}
  },main:{...base.main,plugins:[...(base.main.plugins??[]),{
    name:'di4-ordinary-runtime-verification',enforce:'pre',transform(code,id){
      if(normalizePath(id.split('?')[0])!==entry)return
      if(code.split(anchor).length!==2)throw Error('DI4 ordinary fixture anchor changed')
      return {code:code.replace(anchor,'        await verifyOrdinaryShell(mainWindow)\n        beginQuit()\n        return;')+"\nimport {verifyOrdinaryShell} from '../../devtools/ui-inspector/fixtures/verify-ordinary-main.mjs'\n",map:null}
    }
  }]}}
})
