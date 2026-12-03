import { describe, expect, it } from 'vitest'
import { nextHubView, catalogSections, hubCategoryKeys, hubText, initialHubView } from './hubView'
import type { GameCatalog, CatalogEntry } from './types'
import { LOCALES } from '../types'

const tabs = [{id:'a',archived:false},{id:'b',archived:false}]
const archived = [{id:'a',archived:true}]
const entry = (id:string,featuredOrder?:number,enabled=true):CatalogEntry => ({id,name:id,description:{en:'idle game'},canonicalUrl:'https://example.com/'+id,categories:['idle'],tags:[],enabled,reviewedAt:'2026-12-03',sources:['https://example.com'],featuredOrder})
const catalog:GameCatalog={schemaVersion:1,revision:1,entries:[entry('b',2),entry('a',1),entry('c'),entry('d',0,false)]}
describe('hub view',()=>{
  it('opens Hub for empty or archived-only and resumes a visible game otherwise',()=>{
    expect(initialHubView([])).toBe(true)
    expect(initialHubView(archived)).toBe(true)
    expect(initialHubView(tabs)).toBe(false)

  })
  it('keeps Hub open across account/metadata updates but exits on changed active game',()=>{
    expect(nextHubView(true,'a','a',tabs)).toBe(true)
    expect(nextHubView(true,'a','b',tabs)).toBe(false)
    expect(nextHubView(false,'a',null,archived)).toBe(true)
    expect(nextHubView(true,null,'a',tabs)).toBe(false)
  })
  it('filters both sections, featured order is deterministic and disabled entries excluded',()=>{
    expect(catalogSections(catalog,'en','','').featured.map(e=>e.id)).toEqual(['a','b'])
    expect(catalogSections(catalog,'en','','').all.map(e=>e.id)).toEqual(['a','b','c'])
    expect(catalogSections(catalog,'en','c','').featured).toEqual([])
    expect(catalogSections(catalog,'en','','rpg').all).toEqual([])
    expect(hubCategoryKeys(catalog)).toEqual(['idle'])
  })
  it('localizes the redesigned detail and support interface in all supported locales',()=>{
    for (const locale of LOCALES) for (const key of ['supportTitle','supportIntro','supportAction','supportDisclosure','browserNotice','aboutGame','gameInfo','gameTags','visitOfficial','coverIllustrative','openGame','coverUnavailable'] as const) expect(hubText(locale,key).trim().length).toBeGreaterThan(0)
  })
  it('provides every Hub label in all supported locales',()=>{
    for(const locale of LOCALES) for(const key of ['title','subtitle','manual','search','featured','all','empty','noResults','refresh','added','archived','details','source','reviewed','referral','loading','error','clear','back','noAccount','filter','categoryAll','catalogUnavailable','later','official','checking','ready','revision','return','closeDetails','background','manualHint','namePlaceholder'] as const) expect(hubText(locale,key).trim().length).toBeGreaterThan(0)
  })
})
