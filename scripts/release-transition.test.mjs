import assert from 'node:assert/strict'
import {test} from 'node:test'
import {validateTransition,verifyTransitionPhase} from './release-transition.mjs'
const old={version:'0.4.33',sha256:'a'.repeat(64)}, next={version:'0.4.34',sha256:'b'.repeat(64)}
const nonce='c'.repeat(32)
const result={ok:true,nonce,phase:'check',accounts:3,version:next.version}
const shutdown={ok:true,shutdown:true,portable:true,version:next.version}
test('requires distinct increasing stable release identities',()=>{
  assert.equal(validateTransition(old,next),true)
  for(const bad of [old,{...next,sha256:old.sha256},{...next,version:'0.4.32'},{...next,version:'0.4.35-beta.1'},{...next,sha256:'x'}])assert.throws(()=>validateTransition(old,bad))
})
test('requires real matching phase and graceful shutdown',()=>{
  const args={result,shutdown,nonce,phase:'check',version:next.version,portable:true}
  assert.equal(verifyTransitionPhase(args),true)
  for(const patch of [{result:{...result,nonce:'wrong'}},{result:{...result,accounts:2}},{result:{...result,phase:'seed'}},{shutdown:{...shutdown,ok:false}},{shutdown:{...shutdown,version:old.version}},{shutdown:{...shutdown,portable:false}}])assert.throws(()=>verifyTransitionPhase({...args,...patch}))
})
