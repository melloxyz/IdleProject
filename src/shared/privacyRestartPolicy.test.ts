import {describe,it,expect} from 'vitest'
import {validatePrivacyRestartInvocation,validatePrivacyRestartMarker} from './privacyRestartPolicy'
const base={verifying:true,result:'1',phase:'seed',packaged:true,profileProvided:true,portable:false,otherPhase:false,nonce:'a'.repeat(32),version:'0.4.34'}
const marker={nonce:base.nonce,url:'http://127.0.0.1:12345/',phase:'seed',version:base.version,packaged:true,portable:false}
describe('isolated privacy restart policy',()=>{
  it('allows exact source and packaged modes including Portable',()=>{
    expect(validatePrivacyRestartInvocation(base)).toBe(true)
    expect(validatePrivacyRestartInvocation({...base,packaged:false})).toBe(true)
    expect(validatePrivacyRestartInvocation({...base,portable:true,profileProvided:false})).toBe(true)
  })
  it('rejects ambiguous or unguarded invocations',()=>{
    for(const patch of [{verifying:false},{result:undefined},{phase:'unknown'},{otherPhase:true},{nonce:''},{profileProvided:false},{portable:true},{portable:true,profileProvided:false,packaged:false}]){
      expect(validatePrivacyRestartInvocation({...base,...patch})).toBe(false)
    }
  })
  it('binds marker to exact phase, version and package mode',()=>{
    expect(validatePrivacyRestartMarker(marker,base)).toBe(true)
    for(const patch of [{phase:'check'},{version:'0.4.33'},{packaged:false},{portable:true},{nonce:'b'.repeat(32)},{url:'https://example.com/'},{url:'http://127.0.0.1:99999/'},{extra:1}]){
      expect(validatePrivacyRestartMarker({...marker,...patch},base)).toBe(false)
    }
    for(const bad of [null,[],{}])expect(validatePrivacyRestartMarker(bad,base)).toBe(false)
  })
})
