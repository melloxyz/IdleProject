import {describe,it,expect} from 'vitest'
import {projectInventory,projectMarket} from '../../main/extensions/pokeidle/inventoryMarket'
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