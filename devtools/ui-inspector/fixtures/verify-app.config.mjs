import {resolve} from 'node:path'
import {normalizePath} from 'vite'
import {defineConfig} from 'electron-vite'
import dedicated from '../electron.vite.config.mjs'
export default defineConfig(env=>{
  if(process.env.IDLEPROJECT_DI1_FIXTURE!=='1'||process.env.IDLEPROJECT_VERIFY_RESULT!=='1')throw Error('DI1 application test only')
  const base=dedicated(env)
  const entry=normalizePath(resolve('src/main/index.ts'))
  const anchor='        await verifyUi(mainWindow,(id,contents)=>extensionCenter?.verificationCompanion(id,contents),()=>extensionCenter?.verificationEnableLive())'
  return {...base,main:{...base.main,plugins:[...(base.main.plugins??[]),{
    name:'di1-app-verification-only',enforce:'pre',transform(code,id){
      if(normalizePath(id.split('?')[0])!==entry)return
      if(code.split(anchor).length!==2)throw Error('DI1 fixture anchor changed')
      return {code:code.replace(anchor,'        await verifyAppInspector(mainWindow)\n        beginQuit()\n        return;')+"\nimport {verifyAppInspector} from '../../devtools/ui-inspector/fixtures/verify-app-main.mjs'\n",map:null}
    }
  }]}}
})
