import { resolve } from 'node:path'
import {realpathSync} from 'node:fs'
import { defineConfig } from 'electron-vite'
import { normalizePath } from 'vite'
import base from '../../electron.vite.config.ts'
import { inspectorAllowed, stageEdits, assertFreshProfile } from './launch-policy.mjs'
import {eligibleSource,instrumentSource,registryImportFor} from './source-instrumentation.mjs'
import {buildContext} from './build-context.mjs'

export default defineConfig(({command,mode})=>{
  if(!inspectorAllowed(command,mode,process.env.IDLEPROJECT_UI_INSPECTOR)) throw new Error('Inspector requires the dedicated development launcher')
  if(process.platform!=='win32') throw new Error('DI1 isolated profile launch is currently Windows-only')
  assertFreshProfile(process.env.PORTABLE_EXECUTABLE_DIR)
  const root=resolve('.')
  const entry=normalizePath(resolve('src/renderer/src/main.tsx'))
  const stage=normalizePath(resolve('src/renderer/src/components/Stage.tsx'))
  return {
    ...base,
    renderer:{
      ...base.renderer,
      cacheDir:resolve('out/di1-vite-cache'),
      // Prebundle the complete renderer entry set together; do not discover new chunks
      // after Electron has started evaluating React. This is dedicated serve mode only.
      optimizeDeps:{
        noDiscovery:true,
        include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','@heroui/react','zustand','zustand/react/shallow','lucide-react']
      },
      define:{...base.renderer.define,'import.meta.env.IDLEPROJECT_DI1':'true','import.meta.env.IDLEPROJECT_DI2_BUILD':JSON.stringify(buildContext(root))},
      server:{host:'127.0.0.1',port:5188,strictPort:false,hmr:false,fs:{allow:[resolve('.'),realpathSync(resolve('node_modules'))]}},
      plugins:[...(base.renderer.plugins??[]),{
        name:'idleproject-di1-dev-only',
        apply:'serve',
        enforce:'pre',
        transform(code,id){
          const file=eligibleSource(id,root)
          if(!file)return
          const normalized=normalizePath(id)
          const result=instrumentSource(code,file,{
            edits:normalized===stage?stageEdits(code):[],
            registryImport:registryImportFor(id,root),
            append:normalized===entry?"\nimport '../../../devtools/ui-inspector/inspector.mjs'\n":''
          })
          return {code:result.code,map:result.map}
        }
      }]
    }
  }
})
