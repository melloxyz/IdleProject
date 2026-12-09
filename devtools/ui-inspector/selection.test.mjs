import test from 'node:test'
import assert from 'node:assert/strict'
import { rect, intersects, areaBetween, canSelectRect, updateSelection } from './selection.mjs'

test('normalizes reverse drag and rejects invalid or empty geometry', () => {
  assert.deepEqual(areaBetween({x: 30,y: 40},{x: 10,y: 20}),rect(10,20,20,20))
  assert.equal(rect(0,0,Infinity,4),null)
  assert.equal(rect(0,0,0,4),null)
  assert.equal(rect(0,0,-1,4),null)
})
test('intersection excludes mere touching edges', () => {
  assert.equal(intersects(rect(0,0,10,10),rect(10,0,2,2)),false)
  assert.equal(intersects(rect(0,0,10,10),rect(9,0,2,2)),true)
})
test('native surfaces and unknown boundaries fail closed', () => {
  const hole=rect(10,30,100,100)
  assert.equal(canSelectRect(rect(10,0,100,30),[hole]),true)
  assert.equal(canSelectRect(rect(10,0,100,31),[hole]),false)
  assert.equal(canSelectRect(rect(0,0,1,1),null),false)
  assert.equal(canSelectRect(null,[]),false)
  assert.equal(canSelectRect(rect(0,0,1,1),[null]),false)
})
test('single, additive, toggle and bounded selection', () => {
  const a={},b={},c={}
  assert.deepEqual(updateSelection([a],b,false),[b])
  assert.deepEqual(updateSelection([a],b,true),[a,b])
  assert.deepEqual(updateSelection([a,b],a,true),[b])
  assert.deepEqual(updateSelection([a,b],c,true,2),[a,b])
  assert.deepEqual(updateSelection([a],null,false),[a])
})
