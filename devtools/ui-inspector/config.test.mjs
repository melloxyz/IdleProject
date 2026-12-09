import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmdirSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {resolveConfig} from 'electron-vite'
import {normalizePath} from 'vite'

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
      const stage='src/renderer/src/components/Stage.tsx'
      const source=readFileSync(stage,'utf8')
      const transformed=plugin.transform(source,normalizePath(resolve(stage)))
      assert.equal((transformed.code.match(/data-di1-/g)||[]).length,3)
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
