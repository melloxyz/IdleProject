import { describe, expect, it } from 'vitest'
import { planCatalogLaunch, validateCatalogLaunch } from './launch'
import { emptySnapshot, applyAction } from '../workspace'
import { parseCatalog } from './validation'
import { readFileSync } from 'node:fs'

const catalog=parseCatalog(readFileSync('catalog/games.json','utf8'))
const entry=catalog.entries.find(e=>e.id==='pokeidle-io')!
const base={id:entry.id,revision:catalog.revision}
const ids={tabId:'fresh-tab',accountId:'fresh-account'}
const fixture=()=>{
  let s=applyAction(emptySnapshot(),{type:'tab/create',id:'existing',name:'My game',baseUrl:entry.canonicalUrl})
  s=applyAction(s,{type:'account/create',id:'existing-account',tabId:'existing',name:'My account',url:entry.canonicalUrl+'custom'})
  return s
}
describe('GH4 explicit workspace choices',()=>{
  it('opens an existing tab without creating or starting an account',()=>{
    const s=fixture()
    const p=planCatalogLaunch(s,catalog,{...base,openExisting:true,tabId:'existing'},ids)!
    expect(p.actions).toEqual([{type:'tab/activate',id:'existing'}])
    expect(p.accountId).toBeNull()
    expect(p.initialUrl).toBeNull()
    expect(p.actions.reduce(applyAction,s).accounts).toEqual(s.accounts)
  })
  it('reopens archived tab and explicitly starts existing account without referral or URL rewrite',()=>{
    const s=applyAction(fixture(),{type:'tab/close',id:'existing'})
    const p=planCatalogLaunch(s,catalog,{...base,openExisting:true,tabId:'existing',accountId:'existing-account'},ids)!
    const n=p.actions.reduce(applyAction,s)
    expect(n.tabs).toHaveLength(1)
    expect(n.tabs[0]).toMatchObject({archived:false,activeAccountId:'existing-account'})
    expect(n.accounts['existing-account']).toMatchObject({id:'existing-account',url:entry.canonicalUrl+'custom',status:'running'})
    expect(p.initialUrl).toBeNull()
  })
  it('creates a separately named duplicate tab only on explicit choice',()=>{
    const s=fixture()
    const p=planCatalogLaunch(s,catalog,{...base,name:'New player',referral:true,newTabName:'Second game'},ids)!
    const n=p.actions.reduce(applyAction,s)
    expect(n.tabs).toHaveLength(2)
    expect(n.tabs.find(t=>t.id===ids.tabId)).toMatchObject({name:'Second game',baseUrl:entry.canonicalUrl})
    expect(n.accounts['existing-account']).toEqual(s.accounts['existing-account'])
    expect(n.accounts[ids.accountId].url).toBe(entry.canonicalUrl)
    expect(p.initialUrl).toBe(entry.referral!.url)
  })
  it('rejects a stale first-tab confirmation rather than silently reusing or duplicating a newly added tab',()=>{
    const create={...base,name:'First player',referral:false,newTabName:'First game',firstTab:true as const}
    expect(planCatalogLaunch(emptySnapshot(),catalog,create,ids)?.actions[0]).toMatchObject({type:'tab/create',name:'First game'})
    expect(planCatalogLaunch(fixture(),catalog,create,ids)).toBeNull()
    expect(validateCatalogLaunch({...base,name:'First',referral:false,firstTab:true})).toBe(false)
    expect(validateCatalogLaunch({...create,firstTab:false})).toBe(false)
  })
  it('rejects mixed modes, bad names, unrelated accounts, stale revision and wrong tab',()=>{
    const s=fixture()
    expect(validateCatalogLaunch({...base,openExisting:true,tabId:'existing',referral:true})).toBe(false)
    expect(validateCatalogLaunch({...base,name:'New',referral:true,tabId:'existing',newTabName:'Second'})).toBe(false)
    expect(validateCatalogLaunch({...base,name:'New',referral:true,newTabName:'  '})).toBe(false)
    expect(planCatalogLaunch(s,catalog,{...base,openExisting:true,tabId:'existing',accountId:'missing'},ids)).toBeNull()
    expect(planCatalogLaunch(s,catalog,{...base,openExisting:true,tabId:'unrelated'},ids)).toBeNull()
    expect(planCatalogLaunch(s,catalog,{...base,revision:catalog.revision+1,openExisting:true,tabId:'existing'},ids)).toBeNull()
  })
})
