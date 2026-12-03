import { describe, expect, it } from 'vitest'
import { planCatalogLaunch, validateCatalogLaunch } from './launch'
import { emptySnapshot, applyAction, exportMetadata } from '../workspace'
import { parseCatalog } from './validation'
import { readFileSync } from 'node:fs'
import type { WorkspaceSnapshot } from '../types'

const catalog = parseCatalog(readFileSync('catalog/games.json','utf8'))
const entry = catalog.entries.find(e=>e.id==='pokeidle-io')!
const request = {id:entry.id,name:'Player 1',referral:true,revision:catalog.revision}
const ids = {tabId:'tab-new',accountId:'account-new'}
const reduce = (s:WorkspaceSnapshot, plan:NonNullable<ReturnType<typeof planCatalogLaunch>>) => plan.actions.reduce(applyAction,s)
describe('internal catalog launch',()=>{
  it('creates running account using canonical persistent URLs and ephemeral referral launch',()=>{
    const s=emptySnapshot()
    const p=planCatalogLaunch(s,catalog,request,ids)!
    const next=reduce(s,p)
    expect(next.tabs[0].baseUrl).toBe(entry.canonicalUrl)
    expect(next.accounts[ids.accountId]).toMatchObject({name:'Player 1',url:entry.canonicalUrl,homeUrl:entry.canonicalUrl,status:'running'})
    expect(next.tabs[0].activeAccountId).toBe(ids.accountId)
    expect(p.initialUrl).toBe(entry.referral!.url)
    expect(JSON.stringify(exportMetadata(next))).not.toContain('YQNZNDA')
  })
  it('reuses exact existing tabs, preserves earlier accounts and reopens archived tabs',()=>{
    let s=applyAction(emptySnapshot(),{type:'tab/create',id:'existing',name:'Custom name',baseUrl:entry.canonicalUrl})
    s=applyAction(s,{type:'account/create',id:'old',tabId:'existing',name:'Original'})
    s=applyAction(s,{type:'tab/close',id:'existing'})
    const p=planCatalogLaunch(s,catalog,{...request,referral:false},ids)!
    const n=reduce(s,p)
    expect(n.tabs).toHaveLength(1)
    expect(n.tabs[0]).toMatchObject({id:'existing',name:'Custom name',archived:false,accountOrder:['old','account-new']})
    expect(n.accounts.old).toEqual(s.accounts.old)
    expect(p.initialUrl).toBe(entry.canonicalUrl)
  })
  it('requires explicit choice if several exact tabs exist and never matches by domain alone',()=>{
    let s=applyAction(emptySnapshot(),{type:'tab/create',id:'a',name:'A',baseUrl:entry.canonicalUrl})
    s=applyAction(s,{type:'tab/create',id:'b',name:'B',baseUrl:entry.canonicalUrl})
    expect(planCatalogLaunch(s,catalog,request,ids)).toBeNull()
    expect(planCatalogLaunch(s,catalog,{...request,tabId:'b'},ids)?.actions[0]).toEqual({type:'tab/activate',id:'b'})
    s=applyAction(emptySnapshot(),{type:'tab/create',id:'custom',name:'Other',baseUrl:entry.canonicalUrl+'custom'})
    expect(planCatalogLaunch(s,catalog,{...request,tabId:'custom'},ids)).toBeNull()
    expect(planCatalogLaunch(s,catalog,request,ids)?.actions[0].type).toBe('tab/create')
  })
  it('rejects changed revision, disabled or unknown entry, unavailable referral and invalid name',()=>{
    expect(planCatalogLaunch(emptySnapshot(),catalog,{...request,revision:catalog.revision+1},ids)).toBeNull()
    expect(planCatalogLaunch(emptySnapshot(),{...catalog,entries:[{...entry,enabled:false}]},request,ids)).toBeNull()
    expect(planCatalogLaunch(emptySnapshot(),{...catalog,entries:[{...entry,referral:undefined}]},request,ids)).toBeNull()
    expect(planCatalogLaunch(emptySnapshot(),catalog,{...request,id:'missing'},ids)).toBeNull()
    expect(planCatalogLaunch(emptySnapshot(),catalog,{...request,name:'  '},ids)).toBeNull()
    expect(validateCatalogLaunch({...request,url:'https://example.com'})).toBe(false)
    expect(validateCatalogLaunch({...request,name:'a\n'})).toBe(false)
  })
})
