import {describe,it,expect} from 'vitest'
import {projectInventory,projectMarket} from '../../main/extensions/pokeidle/inventoryMarket'
import {validateCompanionCommand} from './companion'
import {parseDynamicDashboard} from './dynamicDashboard'
const id='a0b1c2d3-e4f5-4678-9abc-0123456789ab'
describe('PC4 capture and sprites',()=>{
 it('validates the distinct v3 permission contract',()=>{
  const spec={version:3,provider:'pokeidle.capture.v3',sections:['inventory','market'],metrics:['trainer'],intervals:[1000,5000],defaultInterval:5000}
  expect(parseDynamicDashboard(JSON.stringify(spec))).toEqual(spec)
  expect(parseDynamicDashboard(JSON.stringify({...spec,version:2}))).toBeNull()
 })
 it('accepts explicit capture only with exact account identity',()=>{
  expect(validateCompanionCommand({kind:'capture',accountId:id})).toBe(true)
  expect(validateCompanionCommand({kind:'capture',accountId:id,selector:'body'})).toBe(false)
 })
 it('keeps verified quantities even if sprite is invalid; never forwards remote URL or SVG',()=>{
  for(const sprite of ['https://example.test/private.png','data:image/svg+xml,<svg/>','data:image/png;base64,AAAA']){
   expect(projectInventory({rows:[{name:'Potion',quantity:'23',sprite}],empty:false,truncated:false}).rows).toEqual([{name:'Potion',quantity:23}])
  }
 })
 it('separates gold offer unit prices from historical transaction totals',()=>{
  expect(projectMarket({rows:[{name:'Potion',gold:'12',unit:true}],empty:false,truncated:false}).rows).toEqual([{name:'Potion',gold:12,unit:true}])
  expect(projectMarket({rows:[{name:'Potion',gold:'12',unit:'yes'}],empty:false,truncated:false}).rows).toEqual([])
 })
})