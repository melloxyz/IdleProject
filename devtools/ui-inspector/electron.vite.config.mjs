import { resolve } from 'node:path'
import {realpathSync} from 'node:fs'
import { defineConfig } from 'electron-vite'
import { normalizePath } from 'vite'
import base from '../../electron.vite.config.ts'
import { inspectorAllowed, markStage, assertFreshProfile } from './launch-policy.mjs'

export default defineConfig(({command,mode})=>{
  if(!inspectorAllowed(command,mode,process.env.IDLEPROJECT_UI_INSPECTOR)) throw new Error('Inspector requires the dedicated development launcher')
  if(process.platform!=='win32') throw new Error('DI1 isolated profile launch is currently Windows-only')
  assertFreshProfile(process.env.PORTABLE_EXECUTABLE_DIR)
  const entry=normalizePath(resolve('src/renderer/src/main.tsx'))
  const stage=normalizePath(resolve('src/renderer/src/components/Stage.tsx'))
  return {
    ...base,
    renderer:{
      ...base.renderer,
      cacheDir:resolve('out/di1-vite-cache'),
      define:{'import.meta.env.IDLEPROJECT_DI1':'true'},
      server:{host:'127.0.0.1',port:5188,strictPort:false,hmr:false,fs:{allow:[resolve('.'),realpathSync(resolve('node_modules'))]}},
      plugins:[...(base.renderer.plugins??[]),{
        name:'idleproject-di1-dev-only',
        apply:'serve',
        enforce:'pre',
        transform(code,id){
          const file=normalizePath(id.split('?')[0])
          if(file===stage) return {code:markStage(code),map:null}
          if(file===entry) return {code:code+"\nimport '../../../devtools/ui-inspector/inspector.mjs'\n",map:null}
        }
      }]
    }
  }
})
