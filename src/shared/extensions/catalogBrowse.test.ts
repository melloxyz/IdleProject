import {describe,it,expect} from 'vitest'
import {projectCatalog} from '../../main/extensions/pokeidle/inventoryMarket'
import {filterCatalog,catalogCategories} from './catalogBrowse'
import {enrichCatalog} from '../../main/extensions/pokeidle/catalogEnrichment'
import type {CatalogRow} from './inventoryMarket'
const rows:CatalogRow[]=[{name:'Évolution Stone',gold:120,kind:'item',category:'stone'},{name:'Potion',gold:12,kind:'item'},{name:'Pikachu',gold:500,kind:'species'}]
describe('RMT browsing',()=>{
 it('searches accent-insensitively, sorts numeric gold and leaves input untouched',()=>{
  expect(filterCatalog(rows,{query:'evolution',kind:'all',category:'all',sort:'price-asc'},'en')).toEqual([rows[0]])
  expect(filterCatalog(rows,{query:'',kind:'item',category:'all',sort:'price-asc'},'en')).toEqual([rows[1],rows[0]])
  expect(filterCatalog(rows,{query:'',kind:'all',category:'all',sort:'price-desc'},'en')).toEqual([rows[2],rows[0],rows[1]])
  expect(rows[0].gold).toBe(120)
 })
 it('filters only observed categories and preserves uncategorized items',()=>{
  expect(catalogCategories(rows)).toEqual(['stone','unknown'])
  expect(filterCatalog(rows,{query:'',kind:'item',category:'unknown',sort:'name'},'en')).toEqual([rows[1]])
 })
 it('joins only unambiguous public item IDs, never names or species',()=>{
  const catalog={status:'partial' as const,rows:[{name:'Stone',gold:99,kind:'item' as const,itemId:12},{name:'Stone',gold:10,kind:'item' as const,itemId:13},{name:'Pikachu',gold:20,kind:'species' as const,itemId:12}]}
  const inventory={status:'partial' as const,rows:[{name:'Translated stone',quantity:1,itemId:12,category:'stone' as const,sprite:'fixture'},{name:'Stone',quantity:1,itemId:14,category:'rare' as const}]}
  expect(enrichCatalog(catalog,inventory).rows).toEqual([{...catalog.rows[0],category:'stone',sprite:'fixture'},catalog.rows[1],catalog.rows[2]])
  expect(enrichCatalog(catalog,{...inventory,rows:[...inventory.rows,inventory.rows[0]]})).toEqual(catalog)
 })
 it('keeps valid prices when optional sprite or category is invalid; rejects identity fields',()=>{
  const wrap=(rows:unknown[])=>({rows,empty:false,truncated:false})
  expect(projectCatalog(wrap([{name:'Stone',gold:'42',kind:'item',sprite:'https://invalid.test/a.png',category:'stone'},{name:'Unknown',gold:'8',kind:'item',category:'private'},{name:'Bad',gold:'9',kind:'item',seller:'secret'}])).rows).toEqual([{name:'Stone',gold:42,kind:'item',category:'stone'},{name:'Unknown',gold:8,kind:'item'}])
 })
})