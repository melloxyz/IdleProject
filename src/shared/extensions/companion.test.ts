import { describe,it,expect } from 'vitest'
import { validateCompanionCommand, companionEligible, companionPanelAccount, companionText } from './companion'
const id='a0b1c2d3-e4f5-4678-9abc-0123456789ab'
describe('PC2 companion boundary',()=>{
  it('accepts only exact account commands',()=>{
    for(const kind of ['open','close','status','read','enable','disable'])expect(validateCompanionCommand({kind,accountId:id})).toBe(true)
    expect(validateCompanionCommand({kind:'interval',accountId:id,interval:1000})).toBe(true)
    expect(validateCompanionCommand({kind:'interval',accountId:id,interval:5000})).toBe(true)
    expect(validateCompanionCommand({kind:'interval',accountId:id,interval:10})).toBe(false)
    for(const value of [{kind:'read',accountId:id,script:'x'},{kind:'read',accountId:id+'\n'},{kind:'buy',accountId:id},{kind:'read',accountId:'other'},null])expect(validateCompanionCommand(value)).toBe(false)
  })
  it('accepts only PokeIdle configured origin and current account context',()=>{
    expect(companionEligible('https://pokeidle.io/app')).toBe(true)
    for(const url of ['http://pokeidle.io','https://pokeidle.io.evil.test','https://pokeidle.io:8443','https://user@pokeidle.io','invalid'])expect(companionEligible(url)).toBe(false)
    expect(companionPanelAccount(id,{id,homeUrl:'https://pokeidle.io',status:'running',poppedOut:false},false)).toBe(id)
    expect(companionPanelAccount(id,{id,homeUrl:'https://pokeidle.io',status:'closed',poppedOut:false},false)).toBe(null)
    expect(companionPanelAccount(id,{id,homeUrl:'https://pokeidle.io',status:'running',poppedOut:true},false)).toBe(null)
    expect(companionPanelAccount(id,{id,homeUrl:'https://pokeidle.io',status:'running',poppedOut:false},true)).toBe(null)
  })
  it('has every label in four locales',()=>{
    for(const locale of ['en','pt','es','zh-Hans'] as const)for(const key of ['title','preview','refresh','returnToGame','enable','disable','locked','ready','partial','unavailable','level','gold','xp','consent','consentDetail'] as const)expect(companionText(locale,key).length).toBeGreaterThan(0)
  })
})
