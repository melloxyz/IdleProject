import {basename,resolve} from 'node:path'
import {normalizePath} from 'vite'
import {defineConfig} from 'electron-vite'
import dedicated from '../electron.vite.config.mjs'
export default defineConfig(env=>{
  if(process.env.IDLEPROJECT_DI1_FIXTURE!=='1'||process.env.IDLEPROJECT_VERIFY_RESULT!=='1')throw Error('DI1 application test only')
  const base=dedicated(env)
  const entry=normalizePath(resolve('src/main/index.ts'))
  const anchor='        await verifyUi(mainWindow,(id,contents)=>extensionCenter?.verificationCompanion(id,contents),()=>extensionCenter?.verificationEnableLive(),startMetricsScheduler)'
  return {...base,renderer:{...base.renderer,cacheDir:resolve('out',basename(process.env.PORTABLE_EXECUTABLE_DIR)+'-vite-cache')},main:{...base.main,plugins:[...(base.main.plugins??[]),{
    name:'di1-app-verification-only',enforce:'pre',transform(code,id){
      if(normalizePath(id.split('?')[0])!==entry)return
      if(code.split(anchor).length!==2)throw Error('DI1 fixture anchor changed')
      const shellAnchor='  const loadShell = () => {'
      if(code.split(shellAnchor).length!==2)throw Error('DI2 diagnostic anchor changed')
      const diagnostic=`  observeFixtureNavigation(contents)
  contents.on('console-message',(details)=>{
    if(details?.level==='error')console.error('DI2 isolated renderer error:',String(details.message).slice(0,500))
  })
`
      // The shared smoke setup seeds an upgrade notice. Acknowledge that actual modal
      // before testing Inspector interaction with unrelated dialogs; keep all its assertions.
      const fixture='        await verifyUpgradeNotice(mainWindow,"Added:\\n- Isolated release notice fixture.")\n        await verifyAppInspector(mainWindow)\n        beginQuit()\n        return;'
      return {code:code.replace(shellAnchor,diagnostic+shellAnchor).replace(anchor,fixture)+"\nimport {verifyAppInspector,observeFixtureNavigation} from '../../devtools/ui-inspector/fixtures/verify-app-main.mjs'\n",map:null}
    }
  }]}}
})
