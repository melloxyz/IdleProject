import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import base from '../electron.vite.config.ts'
import { instrumentRenderer } from './renderer-profile-instrument.mjs'

const variant = process.env.IDLEPROJECT_RENDERER_PROFILE_VARIANT
if (process.env.IDLEPROJECT_VERIFY_PROFILE_BUILD !== '1' || !['before','after'].includes(variant)) throw Error('Explicit renderer profile build required')
const baseline = '67e7b7eae847dcfddc9ea9855e579096321bd859'
const fixture = resolve('scripts/renderer-profile-fixture.mjs')
const files = ['Sidebar.tsx','StatusBar.tsx']
const components = 'src/renderer/src/components/'
const replacements = new Map()
if (variant === 'before') {
  for (const file of files) replacements.set(file,execFileSync('git',['show',baseline+':'+components+file],{encoding:'utf8'}))
}
export default {
  ...base,
  main: {
    ...base.main,
    plugins: [{
      name:'idleproject-renderer-profile-fixture',enforce:'pre',
      resolveId(source,importer) {
        if (source === './performanceVerify' && importer?.replaceAll('\\','/').endsWith('/src/main/index.ts')) return fixture
      }
    },...base.main.plugins]
  },
  renderer: {
    ...base.renderer,
    plugins: [{
      name:'idleproject-renderer-profile-counts',enforce:'pre',
      transform(source,id) {
        const path=id.replaceAll('\\','/').split('?')[0]
        const file=files.find(name=>path.endsWith('/'+components+name))
        if(file) return {code:instrumentRenderer(replacements.get(file)??source,file,variant),map:null}
        if(path.endsWith('/src/renderer/src/App.tsx')) return {code:instrumentRenderer(source,'App.tsx',variant),map:null}
      }
    },...base.renderer.plugins]
  }
}
