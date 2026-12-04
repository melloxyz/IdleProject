import {describe,it,expect} from 'vitest'
import {AutomaticMarketCache} from '../../main/extensions/pokeidle/automaticMarket'
import {parseDynamicDashboard} from './dynamicDashboard'
const binding={accountId:'a',generation:1,digest:'d',revision:1}
const market={status:'partial' as const,rows:[{name:'Stone',gold:25}]}
describe('automatic RMT boundary',()=>{
 it('limits attempts to one per minute and expires old samples',()=>{
  const c=new AutomaticMarketCache()
  expect(c.begin(binding,0)).toBe(true)
  c.accept(binding,market,100)
  expect(c.begin(binding,59999)).toBe(false)
  expect(c.get(binding,60100)).toEqual({market,ageSeconds:60})
  expect(c.begin(binding,60000)).toBe(true)
  expect(c.get(binding,120100)).toBeNull()
 })
 it('does not retain data after a failed read, invalid binding or clear',()=>{
  const c=new AutomaticMarketCache()
  c.begin(binding,0);c.accept(binding,market,100)
  expect(c.get({...binding,generation:2},100)).toBeNull()
  expect(c.get({...binding,revision:2},100)).toBeNull()
  c.begin(binding,60000);c.accept(binding,{status:'unavailable',rows:[]},60100)
  expect(c.get(binding,60100)).toBeNull()
  c.clear();c.accept(binding,market,60200);expect(c.get(binding,60200)).toBeNull()
 })
 it('requires distinct SDK consent scope',()=>{
  const spec={version:5,provider:'pokeidle.market.v5',metrics:['trainer'],intervals:[1000,5000],defaultInterval:5000,sections:['inventory','market']}
  expect(parseDynamicDashboard(JSON.stringify(spec))).toEqual(spec)
  expect(parseDynamicDashboard(JSON.stringify({...spec,version:4}))).toBeNull()
 })
})