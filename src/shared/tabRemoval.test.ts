import {describe,it,expect} from 'vitest'
import {applyAction,emptySnapshot,accountIdsToWipe} from './workspace'
import {validateAction} from './ipcValidation'
import {tabRemovalAction} from './tabRemoval'
const fixture=()=>{
  let s=applyAction(emptySnapshot(),{type:'tab/create',id:'tab-a',name:'A',baseUrl:'https://example.com'})
  s=applyAction(s,{type:'account/create',tabId:'tab-a',id:'acc-a'})
  s=applyAction(s,{type:'account/create',tabId:'tab-a',id:'acc-b'})
  s=applyAction(s,{type:'tab/create',id:'tab-b',name:'B',baseUrl:'https://example.org'})
  return applyAction(s,{type:'account/create',tabId:'tab-b',id:'acc-c'})
}
describe('tab removal and sound defaults',()=>{
  it('starts every new account muted and preserves explicit unmute on later actions',()=>{
    const s=fixture()
    expect(Object.values(s.accounts).every(a=>a.muted)).toBe(true)
    const next=applyAction(s,{type:'account/setMuted',id:'acc-a',muted:false})
    expect(applyAction(next,{type:'account/setStatus',id:'acc-a',status:'running'}).accounts['acc-a'].muted).toBe(false)
    expect(next.accounts['acc-b'].muted).toBe(true)
  })
  it('plans permanent removal of exactly the selected tab and all its accounts',()=>{
    const s=fixture(),action=tabRemovalAction('tab-a')
    expect(validateAction(action,s)).toBe(true)
    expect(accountIdsToWipe(s,action).sort()).toEqual(['acc-a','acc-b'])
    const next=applyAction(s,action)
    expect(next.tabs.map(t=>t.id)).toEqual(['tab-b'])
    expect(Object.keys(next.accounts)).toEqual(['acc-c'])
    expect(applyAction(next,{type:'tab/reopen',id:'tab-a'}).tabs.map(t=>t.id)).toEqual(['tab-b'])
    expect(validateAction({type:'tab/delete',id:'tab-a',wipeAccounts:false},s)).toBe(false)
  })
})
