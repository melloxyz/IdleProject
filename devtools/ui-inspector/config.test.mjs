import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,rmdirSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {resolveConfig} from 'electron-vite'
import {normalizePath,createServer} from 'vite'
import {instrumentSource} from './source-instrumentation.mjs'

const dedicated='devtools/ui-inspector/electron.vite.config.mjs'
const name='idleproject-di1-dev-only'
const plugins=async config=>(await Promise.all((config.config.renderer.plugins??[]).flat(Infinity))).flat(Infinity).filter(Boolean)
test('actual electron-vite config resolves only opt-in serve and transforms actual stage/entry',async()=>{
  const flag=process.env.IDLEPROJECT_UI_INSPECTOR
  const previousProfile=process.env.PORTABLE_EXECUTABLE_DIR
  const profile=mkdtempSync(join(tmpdir(),'idleproject-di1-'))
  try {
    process.env.IDLEPROJECT_UI_INSPECTOR='1'
    process.env.PORTABLE_EXECUTABLE_DIR=profile
    for(const [command,mode] of [['serve','development'],['build','production']]) {
      const base=await resolveConfig({configFile:'electron.vite.config.ts'},command,mode)
      assert(!(await plugins(base)).some(p=>p.name===name))
    }
    await assert.rejects(resolveConfig({configFile:dedicated,mode:'production'},'build','production'))
    if(process.platform==='win32') {
      const config=await resolveConfig({configFile:dedicated,mode:'development'},'serve','development')
      const plugin=(await plugins(config)).find(p=>p.name===name)
      assert(plugin)
      assert.equal(plugin.apply,'serve')
      // Keep the cold-start optimizer deterministic, including generated React runtime imports.
      const optimize=config.config.renderer.optimizeDeps
      assert.equal(optimize?.noDiscovery,true)
      for(const id of ['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','@heroui/react','zustand','zustand/react/shallow','lucide-react'])assert(optimize.include.includes(id),id)
      const stage='src/renderer/src/components/Stage.tsx'
      const source=readFileSync(stage,'utf8')
      const transformed=plugin.transform(source,normalizePath(resolve(stage)))
      assert.equal((transformed.code.match(/data-di1-/g)||[]).length,3)
      assert(transformed.map.mappings.length>0)
      const original=instrumentSource(source,stage)
      for(const d of original.descriptors)assert(transformed.code.includes('data-di2-source='+JSON.stringify(d.anchor)))
      assert.equal(plugin.transform(source,normalizePath(resolve(stage))+'?raw'),undefined)
      const entry='src/renderer/src/main.tsx'
      assert.match(plugin.transform(readFileSync(entry,'utf8'),normalizePath(resolve(entry))).code,/devtools\/ui-inspector\/inspector\.mjs/)
      delete process.env.PORTABLE_EXECUTABLE_DIR
      await assert.rejects(resolveConfig({configFile:dedicated,mode:'development'},'serve','development'))
      process.env.PORTABLE_EXECUTABLE_DIR=profile
    } else {
      await assert.rejects(resolveConfig({configFile:dedicated,mode:'development'},'serve','development'))
    }
    delete process.env.IDLEPROJECT_UI_INSPECTOR
    await assert.rejects(resolveConfig({configFile:dedicated,mode:'development'},'serve','development'))
  } finally {
    if(flag===undefined) delete process.env.IDLEPROJECT_UI_INSPECTOR
    else process.env.IDLEPROJECT_UI_INSPECTOR=flag
    if(previousProfile===undefined) delete process.env.PORTABLE_EXECUTABLE_DIR
    else process.env.PORTABLE_EXECUTABLE_DIR=previousProfile
    rmdirSync(profile)
  }
})

test('dedicated Vite middleware transforms real Chrome, Stage and entry', {skip:process.platform!=='win32'}, async()=>{
  const flag=process.env.IDLEPROJECT_UI_INSPECTOR
  const previousProfile=process.env.PORTABLE_EXECUTABLE_DIR
  const profile=mkdtempSync(join(tmpdir(),'idleproject-di1-'))
  let server,cache
  try{
    process.env.IDLEPROJECT_UI_INSPECTOR='1'
    process.env.PORTABLE_EXECUTABLE_DIR=profile
    const {config}=await resolveConfig({configFile:dedicated,mode:'development'},'serve','development')
    mkdirSync(resolve('out'),{recursive:true})
    cache=mkdtempSync(join(resolve('out'),'di1-config-probe-'))
    server=await createServer({...config.renderer,cacheDir:cache,configFile:false,server:{...config.renderer.server,middlewareMode:true,watch:null}})
    const chrome=await server.transformRequest('/src/components/Chrome.tsx')
    assert(chrome?.code.includes('data-di2-source'))
    assert(chrome.code.includes('src/renderer/src/components/Chrome.tsx:'))
    assert(chrome.code.includes('registerSources'))
    assert(chrome.map.sources.some(s=>s.endsWith('Chrome.tsx')))
    const stage=await server.transformRequest('/src/components/Stage.tsx')
    assert(stage?.code.includes('data-di1-stage')&&stage.code.includes('data-di2-source'))
    const entry=await server.transformRequest('/src/main.tsx')
    assert(entry?.code.includes('devtools/ui-inspector/inspector.mjs'))
  }finally{
    await server?.close()
    if(cache)rmSync(cache,{recursive:true,force:true,maxRetries:5,retryDelay:500})
    if(flag===undefined)delete process.env.IDLEPROJECT_UI_INSPECTOR
    else process.env.IDLEPROJECT_UI_INSPECTOR=flag
    if(previousProfile===undefined)delete process.env.PORTABLE_EXECUTABLE_DIR
    else process.env.PORTABLE_EXECUTABLE_DIR=previousProfile
    rmdirSync(profile)
  }
})
