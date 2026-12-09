import test from 'node:test'
import {mkdtempSync, writeFileSync, unlinkSync, rmdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import { inspectorAllowed, launchEnvironment, markStage, assertFreshProfile } from './launch-policy.mjs'

test('only explicit development serve enables inspector',()=>{
  assert.equal(inspectorAllowed('serve','development','1'),true)
  for(const args of [['build','development','1'],['serve','production','1'],['serve','development',undefined],['serve','development','0']]) assert.equal(inspectorAllowed(...args),false)
})
test('isolated launch strips inherited debug, verification and portable flags',()=>{
  const env=launchEnvironment({PATH:'path',ELECTRON_RUN_AS_NODE:'1',REMOTE_DEBUGGING_PORT:'9222',V8_INSPECTOR_PORT:'9229',NO_SANDBOX:'1',ELECTRON_CLI_ARGS:'[]',ELECTRON_ENTRY:'other',IDLEPROJECT_VERIFY_PROFILE:'old',PORTABLE_EXECUTABLE_DIR:'real'},'fresh')
  assert.deepEqual(env,{PATH:'path',IDLEPROJECT_UI_INSPECTOR:'1',PORTABLE_EXECUTABLE_DIR:'fresh'})
})
test('stage transform marks only known frame/header/stage anchors and fails on drift',()=>{
  const source='<section ref={ref} className="x"><div key={account.id} className="absolute overflow-hidden rounded-sm ring-1 ring-black/40"><div className="flex h-[30px] items-center gap-2 px-2"></div></div></section>'
  const marked=markStage(source)
  assert.match(marked,/data-di1-stage=""/)
  assert.match(marked,/data-di1-native-frame=/)
  assert.match(marked,/data-di1-stage-header=""/)
  assert.throws(()=>markStage(source.replace('key={account.id}','key={other.id}')))
  assert.throws(()=>markStage(source+source))
})

test('fresh profile required; rejects ordinary paths and existing content',()=>{
  const directory=mkdtempSync(join(tmpdir(),'idleproject-di1-'))
  const file=join(directory,'synthetic')
  try {
    assert.doesNotThrow(()=>assertFreshProfile(directory))
    assert.throws(()=>assertFreshProfile(tmpdir()))
    writeFileSync(file,'synthetic')
    assert.throws(()=>assertFreshProfile(directory))
  } finally {
    try {unlinkSync(file)} catch { /* no test file created */ }
    rmdirSync(directory)
  }
})