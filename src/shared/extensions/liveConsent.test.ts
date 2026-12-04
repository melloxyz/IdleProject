import {describe,it,expect} from 'vitest'
import {PanelConsent,eligibleLiveAccount} from '../../main/extensions/pokeidle/liveConsent'
const a='a',b='b',source={},other={}
describe('PC3 live panel consent',()=>{
  it('requires explicit same-panel consent, binds source and generation, and revokes on change',()=>{
    const gate=new PanelConsent()
    const first=gate.open(a)
    expect(gate.authority(a,source,1)).toBeNull()
    expect(gate.allow(b,first,source,1)).toBe(false)
    expect(gate.allow(a,first,source,1)).toBe(true)
    expect(gate.authority(a,source,1)).not.toBeNull()
    expect(gate.authority(a,other,1)).toBeNull()
    expect(gate.authority(a,source,2)).toBeNull()
    gate.invalidate(a)
    expect(gate.authority(a,source,1)).toBeNull()
    expect(gate.allow(a,first,source,1)).toBe(false)
    const next=gate.open(b)
    expect(gate.allow(b,next,other,2)).toBe(true)
    gate.close(a)
    expect(gate.authority(b,other,2)).not.toBeNull()
    gate.close(b)
    expect(gate.authority(b,other,2)).toBeNull()
  })
  it('requires exact origin, running embedded account and active tab',()=>{
    const account={id:a,tabId:'game',homeUrl:'https://pokeidle.io',status:'running' as const,poppedOut:false}
    expect(eligibleLiveAccount(account,'game','https://pokeidle.io/app?ref=fixture')).toBe(true)
    for(const url of ['https://pokeidle.io/','https://other.test/app','https://user@pokeidle.io/app','https://pokeidle.io:8443/app'])expect(eligibleLiveAccount(account,'game',url)).toBe(false)
    expect(eligibleLiveAccount(account,'other','https://pokeidle.io/app')).toBe(false)
    expect(eligibleLiveAccount({...account,poppedOut:true},'game','https://pokeidle.io/app')).toBe(false)
    expect(eligibleLiveAccount({...account,status:'closed'},'game','https://pokeidle.io/app')).toBe(false)
  })
  it('rejects completion of an old confirmation after closing and reopening the identical view',()=>{
    const gate=new PanelConsent()
    const stale=gate.open(a)
    expect(gate.allow(a,stale,source,1)).toBe(true)
    gate.close(a)
    const fresh=gate.open(a)
    expect(fresh).not.toBe(stale)
    expect(gate.allow(a,stale,source,1)).toBe(false)
    expect(gate.authority(a,source,1)).toBeNull()
    expect(gate.allow(a,fresh,source,1)).toBe(true)
    expect(gate.authority(a,source,1)).toBe(fresh)
    expect(gate.allow(a,stale,source,1)).toBe(false)
    expect(gate.authority(a,source,1)).toBe(fresh)
  })

})