import {describe,it,expect} from 'vitest'
import {projectInventory,projectMarket,projectCatalog} from '../../main/extensions/pokeidle/inventoryMarket'
import {AutomaticInventoryCache} from '../../main/extensions/pokeidle/automaticInventory'
import {AutomaticMarketCache} from '../../main/extensions/pokeidle/automaticMarket'
import {parseDynamicDashboard} from './dynamicDashboard'
describe('PC4 visible inventory and gold history',()=>{
 it('distinguishes absent, explicitly empty and bounded partial inventory',()=>{
  expect(projectInventory(null)).toEqual({status:'unavailable',rows:[]})
  expect(projectInventory({rows:[],empty:true,truncated:false})).toEqual({status:'empty',rows:[]})
  expect(projectInventory({rows:[],empty:false,truncated:false}).status).toBe('unavailable')
  expect(projectInventory({rows:[{name:'Potion',quantity:'1.234'},{name:'Poké Ball',quantity:'0'}],empty:false,truncated:false})).toEqual({status:'partial',rows:[{name:'Potion',quantity:1234},{name:'Poké Ball',quantity:0}]})
 })
 it('rejects invalid quantity, text, excessive rows, and extra fields',()=>{
  expect(projectInventory({rows:[{name:'Potion',quantity:'1.2k'},{name:'X',quantity:'-1'},{name:'bad\u0000',quantity:'2'}],empty:false,truncated:false}).rows).toEqual([])
  expect(projectInventory({rows:Array(101).fill({name:'Potion',quantity:'1'}),empty:false,truncated:false}).status).toBe('unavailable')
  expect(projectInventory({rows:[{name:'Potion',quantity:'1',token:'secret'}],empty:false,truncated:false}).rows).toEqual([])
 })
 it('accepts gold totals only, never unit-price inference or unknown currencies',()=>{
  const rows=[{name:'Potion × 3',gold:'1.200'},{name:'Pokémon',gold:'0'},{name:'Gem',gold:null},{name:'Bad',gold:'12.5'}]
  expect(projectMarket({rows,empty:false,truncated:false})).toEqual({status:'partial',rows:[{name:'Potion × 3',gold:1200},{name:'Pokémon',gold:0}]})
  expect(projectMarket(null).status).toBe('unavailable')
  expect(projectMarket({rows:[],empty:false,truncated:false}).status).toBe('unavailable')
 })
 it('requires a new exact provider contract for inventory and market',()=>{
  const v={version:2,provider:'pokeidle.overview.v2',metrics:['trainer'],intervals:[1000,5000],defaultInterval:5000,sections:['inventory','market']}
  expect(parseDynamicDashboard(JSON.stringify(v))).toEqual(v)
  for(const bad of [{...v,sections:['inventory','inventory']},{...v,sections:['wallet']},{...v,version:1},{...v,provider:'pokeidle.hunt.v1'}])expect(parseDynamicDashboard(JSON.stringify(bad))).toBeNull()
 })
})
describe('AS3 projected data and cache privacy boundaries',()=>{
 it('keeps forbidden fields out of inventory, gold history, catalog, and cached projections with positive controls',()=>{
  const canary='synthetic-as3-private-field-canary'
  const wrap=(rows:unknown[])=>({rows,empty:false,truncated:false})
  const inventory=projectInventory(wrap([{name:'Potion',quantity:'3',sprite:'https://fixture.invalid/'+canary},{name:'Hidden',quantity:'2',token:canary}]))
  const market=projectMarket(wrap([{name:'Stone',gold:'25'},{name:'Private',gold:'50',buyer:canary,seller:canary},{name:'Forbidden',gold:'1',currency:canary}]))
  const catalog=projectCatalog(wrap([{name:'Stone',gold:'25',kind:'item',category:canary},{name:'Private',gold:'4',kind:'item',accountId:canary}]))
  expect(inventory.rows).toEqual([{name:'Potion',quantity:3}])
  expect(market.rows).toEqual([{name:'Stone',gold:25}])
  expect(catalog.rows).toEqual([{name:'Stone',gold:25,kind:'item'}])
  const binding={accountId:'fixture-a',generation:1,digest:'a'.repeat(64),revision:1}
  const ic=new AutomaticInventoryCache(),mc=new AutomaticMarketCache()
  expect(ic.begin(binding,0)).toBe(true);expect(mc.begin(binding,0)).toBe(true)
  ic.accept(binding,inventory,1);mc.accept(binding,market,1,catalog)
  expect(JSON.stringify([ic.get(binding,2),mc.get(binding,2)])).not.toContain(canary)
  for(const stale of [{...binding,accountId:'fixture-b'},{...binding,generation:2},{...binding,digest:'b'.repeat(64)},{...binding,revision:2}]){
   expect(ic.get(stale,2)).toBeNull();expect(mc.get(stale,2)).toBeNull()
  }
  ic.clear();mc.clear()
  ic.accept(binding,inventory,3);mc.accept(binding,market,3,catalog)
  expect(ic.get(binding,4)).toBeNull();expect(mc.get(binding,4)).toBeNull()
 })
 it('rejects accessor-based projected data without evaluating the getter',()=>{
  let invoked=0
  const row={name:'Potion',get quantity(){invoked++;return '3'}}
  const slice={get rows(){invoked++;return [row]},empty:false,truncated:false}
  expect(projectInventory(slice).status).toBe('unavailable')
  expect(projectInventory({rows:[row],empty:false,truncated:false}).rows).toEqual([])
  expect(invoked).toBe(0)
 })
})
