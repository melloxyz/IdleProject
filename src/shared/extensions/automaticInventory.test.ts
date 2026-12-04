import {describe,it,expect} from 'vitest'
import {AutomaticInventoryCache} from '../../main/extensions/pokeidle/automaticInventory'
import {parseDynamicDashboard} from './dynamicDashboard'
const binding={accountId:'a',generation:1,digest:'d',revision:1}
const inventory={status:'partial' as const,rows:[{name:'Potion',quantity:3}]}
describe('autonomous inventory boundary',()=>{
 it('scans at most every 15 seconds and isolates account, generation and grant revision',()=>{
  const c=new AutomaticInventoryCache()
  expect(c.begin(binding,0)).toBe(true)
  c.accept(binding,inventory,10)
  expect(c.begin(binding,1000)).toBe(false)
  expect(c.get(binding,1000)).toEqual({inventory,ageSeconds:0})
  expect(c.get({...binding,accountId:'b'},1000)).toBeNull()
  expect(c.get({...binding,generation:2},1000)).toBeNull()
  expect(c.get({...binding,revision:2},1000)).toBeNull()
  expect(c.begin(binding,15000)).toBe(true)
  expect(c.get(binding,30010)).toBeNull()
  c.clear()
  expect(c.get(binding,15000)).toBeNull()
 })
 it('clears stale values on failed scan and resets binding',()=>{
  const c=new AutomaticInventoryCache()
  c.begin(binding,0);c.accept(binding,inventory,10)
  c.begin(binding,15000);c.accept(binding,{status:'unavailable',rows:[]},15001)
  expect(c.get(binding,15002)).toBeNull()
  expect(c.begin({...binding,generation:2},15002)).toBe(true)
  c.accept(binding,inventory,15003)
  expect(c.get({...binding,generation:2},15004)).toBeNull()
 })
 it('requires a new explicit versioned provider',()=>{
  const spec={version:4,provider:'pokeidle.autonomous.v4',sections:['inventory','market'],metrics:['trainer'],intervals:[1000,5000],defaultInterval:5000}
  expect(parseDynamicDashboard(JSON.stringify(spec))).toEqual(spec)
  expect(parseDynamicDashboard(JSON.stringify({...spec,version:3}))).toBeNull()
 })
})