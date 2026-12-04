import {describe,it,expect} from 'vitest'
import {projectCatalog} from '../../main/extensions/pokeidle/inventoryMarket'
import {AutomaticMarketCache} from '../../main/extensions/pokeidle/automaticMarket'
import {parseDynamicDashboard} from './dynamicDashboard'
describe('RMT catalog projection',()=>{
 const wrap=(rows:unknown[])=>({rows,empty:false,truncated:false})
 it('preserves separate item and species minimums, excludes unknown and malformed rows',()=>{
  expect(projectCatalog(wrap([{name:'Stone',gold:'1.234',kind:'item'},{name:'Pikachu',gold:'200000',kind:'species'},{name:'Unknown',gold:'2k',kind:'item'},{name:'Bad',gold:'8',kind:'history'},{name:'Secret',gold:'8',kind:'item',seller:'private'}]))).toEqual({status:'partial',rows:[{name:'Stone',gold:1234,kind:'item'},{name:'Pikachu',gold:200000,kind:'species'}]})
  expect(projectCatalog(null).status).toBe('unavailable')
  expect(projectCatalog(wrap([])).status).toBe('unavailable')
 })
 it('cache keeps history and catalog independently, and invalidates scope',()=>{
  const c=new AutomaticMarketCache(),b={accountId:'a',generation:1,digest:'d',revision:1}
  const unavailable={status:'unavailable' as const,rows:[]}
  const catalog=projectCatalog(wrap([{name:'Stone',gold:'25',kind:'item'}]))
  c.begin(b,0);c.accept(b,unavailable,100,catalog)
  expect(c.get(b,101)).toEqual({market:unavailable,catalog,ageSeconds:0})
  expect(c.get({...b,generation:2},101)).toBeNull()
  c.begin(b,60000);c.accept(b,unavailable,60100,unavailable);expect(c.get(b,60101)).toBeNull()
 })
 it('requires version 6 for catalog scope',()=>{
  const v={version:6,provider:'pokeidle.catalog.v6',sections:['inventory','market'],metrics:['trainer'],intervals:[1000,5000],defaultInterval:5000}
  expect(parseDynamicDashboard(JSON.stringify(v))).toEqual(v)
  expect(parseDynamicDashboard(JSON.stringify({...v,version:5}))).toBeNull()
 })
 it('requires an explicit version 7 native automation read scope',()=>{
  const v={version:7,provider:'pokeidle.automation.v7',sections:['inventory','market','automation'],metrics:['trainer'],intervals:[1000,5000],defaultInterval:5000}
  expect(parseDynamicDashboard(JSON.stringify(v))).toEqual(v)
  expect(parseDynamicDashboard(JSON.stringify({...v,version:6}))).toBeNull()
  expect(parseDynamicDashboard(JSON.stringify({...v,sections:['inventory','market']}))).toBeNull()
  expect(parseDynamicDashboard(JSON.stringify({...v,write:true}))).toBeNull()
 })
 it('requires exact v8 native controls scope',()=>{
  const v={version:8,provider:'pokeidle.native-controls.v8',sections:['inventory','market','automation'],metrics:['trainer'],intervals:[1000,5000],defaultInterval:5000}
  expect(parseDynamicDashboard(JSON.stringify(v))).toEqual(v)
  expect(parseDynamicDashboard(JSON.stringify({...v,version:7}))).toBeNull()
  expect(parseDynamicDashboard(JSON.stringify({...v,script:'arbitrary'}))).toBeNull()
 })
})