import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareWindowPhase,assertWindowPhase} from './sustained-window-phase.mjs'
function fixture(states){
 let show=0,hide=0,i=0,elapsed=0
 const win={isDestroyed:()=>false,isMinimized:()=>false,isVisible:()=>states[Math.min(i,states.length-1)],showInactive:()=>show++,hide:()=>hide++}
 const wait=async ms=>{i++;elapsed+=ms}
 return {win,wait,counts:()=>({show,hide,elapsed})}
}
test('waits for delayed native visibility before measurement without focusing window',async()=>{
 const f=fixture([false,false,true,true])
 await prepareWindowPhase(f.win,'visible',{wait:f.wait})
 assert.ok(f.counts().show>=1);assert.equal(f.counts().hide,0);assert.ok(f.counts().elapsed>=1000)
 assert.doesNotThrow(()=>assertWindowPhase(f.win,'visible'))
})
test('rejects missing visibility and minimized visible window; never treats hidden as visible',async()=>{
 const f=fixture([false])
 await assert.rejects(prepareWindowPhase(f.win,'visible',{wait:f.wait}),/visibility/)
 assert.throws(()=>assertWindowPhase({...f.win,isVisible:()=>true,isMinimized:()=>true},'visible'),/observed=minimized/)
 assert.throws(()=>assertWindowPhase(f.win,'visible'),/observed=hidden/)
 assert.throws(()=>assertWindowPhase(f.win,'invalid'),/phase/)
 assert.ok(f.counts().show<=3)
})
test('hidden preparation and timed state assertion remain strict',async()=>{
 const f=fixture([true,false,false])
 await prepareWindowPhase(f.win,'hidden',{wait:f.wait})
 assert.equal(f.counts().show,0);assert.equal(f.counts().hide,1)
 assert.throws(()=>assertWindowPhase({...f.win,isVisible:()=>true},'hidden'),/visibility/)
})
