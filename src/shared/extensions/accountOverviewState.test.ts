import {describe,expect,it} from 'vitest'
import {AccountOverviewState} from '../../main/extensions/pokeidle/accountOverviewState'
const account='a0b1c2d3-e4f5-4678-9abc-0123456789ab'
const other='b0b1c2d3-e4f5-4678-9abc-0123456789ab'
const source={accountId:account,generation:1}
describe('PC4 structured account overview',()=>{
 it('requires an authorized initial snapshot; missing is not empty',()=>{
  const s=new AccountOverviewState(source)
  expect(s.apply(source,1,'delta',{items:{1:5}})).toBe(false)
  expect(s.current()).toBeNull()
  expect(s.apply(source,2,'snapshot',{balls:{}})).toBe(true)
  expect(s.current()).toEqual({items:null,balls:[],vip:null})
 })
 it('replaces provided maps rather than merging and preserves omitted maps',()=>{
  const s=new AccountOverviewState(source)
  expect(s.apply(source,1,'snapshot',{items:{1:3,2:5},balls:{1:20},vip:{autoPotion:false}})).toBe(true)
  expect(s.apply(source,2,'delta',{items:{2:8},vip:{autoPotion:true}})).toBe(true)
  expect(s.current()).toEqual({items:[{id:2,quantity:8}],balls:[{id:1,quantity:20}],vip:{autoPotion:true}})
  expect(s.apply(source,3,'delta',{items:{}})).toBe(true)
  expect(s.current()?.items).toEqual([])
 })
 it('rejects cross-account and old-generation events and clears on a gap',()=>{
  const s=new AccountOverviewState(source)
  s.apply(source,1,'snapshot',{items:{1:3}})
  expect(s.apply({...source,accountId:other},2,'delta',{items:{1:99}})).toBe(false)
  expect(s.apply({...source,generation:2},2,'delta',{items:{1:99}})).toBe(false)
  expect(s.apply(source,1,'delta',{items:{1:99}})).toBe(false)
  expect(s.current()?.items).toEqual([{id:1,quantity:3}])
  expect(s.apply(source,3,'delta',{items:{1:99}})).toBe(false)
  expect(s.current()).toBeNull()
  expect(s.apply(source,4,'delta',{items:{1:8}})).toBe(false)
  expect(s.apply(source,5,'snapshot',{items:{1:8}})).toBe(true)
  s.reset()
  expect(s.current()).toBeNull()
 })
 it('fails closed on malformed counts, unknown keys, and unexpected fields',()=>{
  for(const value of [{items:{1:-1}},{items:{'1.5':2}},{items:{1:1.5}},{items:{1:'2'}},{items:{1:2},token:'secret'},{vip:{autoPotion:'false'}},{vip:{autoPotion:false,arbitrary:true}}]){
   const s=new AccountOverviewState(source)
   expect(s.apply(source,1,'snapshot',value)).toBe(false)
   expect(s.current()).toBeNull()
  }
 })
 it('does not infer VIP entitlement or enabled state from missing values',()=>{
  const s=new AccountOverviewState(source)
  s.apply(source,1,'snapshot',{vip:{returnToHunt:false,captureUntilCaught:true}})
  expect(s.current()?.vip).toEqual({returnToHunt:false,captureUntilCaught:true})
  s.apply(source,2,'delta',{vip:{autoPotion:false}})
  expect(s.current()?.vip).toEqual({autoPotion:false})
 })
})