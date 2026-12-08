import { describe,expect,it,vi } from 'vitest'
import { createSecurityPolicyOpener } from '../main/supportSecurityPolicy'
import { SECURITY_POLICY_URL } from './securityPolicy'

function fixture(){
  const allowed=vi.fn(()=>true)
  const open=vi.fn<(url:string)=>Promise<void>>(async()=>{})
  const launch=createSecurityPolicyOpener({allowed,open})
  return {allowed,open,launch}
}
describe('F5 fixed security policy route',()=>{
  it('does nothing until explicitly invoked and opens only the official security landing page',async()=>{
    const f=fixture()
    expect(SECURITY_POLICY_URL).toBe('https://github.com/melloxyz/IdleProject/security')
    expect(f.open).not.toHaveBeenCalled()
    expect(await f.launch()).toBe('opened')
    expect(f.open).toHaveBeenCalledExactlyOnceWith(SECURITY_POLICY_URL)
  })
  it('does not open when the trusted workspace is unavailable',async()=>{
    const f=fixture()
    f.allowed.mockReturnValue(false)
    expect(await f.launch()).toBe('unavailable')
    expect(f.open).not.toHaveBeenCalled()
  })
  it('rejects extra arguments without dispatching anything',async()=>{
    const f=fixture()
    expect(await f.launch('https://example.invalid')).toBe('invalid')
    expect(await f.launch(undefined)).toBe('invalid')
    expect(await f.launch({report:'private data'})).toBe('invalid')
    expect(f.open).not.toHaveBeenCalled()
  })
  it('suppresses concurrent requests and permits an explicit retry after failure',async()=>{
    const f=fixture()
    let fail!:()=>void
    f.open.mockImplementationOnce(()=>new Promise<void>((_,reject)=>{fail=()=>reject(new Error('synthetic secret'))}))
    const pending=f.launch()
    expect(await f.launch()).toBe('busy')
    fail()
    expect(await pending).toBe('failed')
    expect(await f.launch()).toBe('opened')
    expect(f.open.mock.calls).toEqual([[SECURITY_POLICY_URL],[SECURITY_POLICY_URL]])
  })
  it('reports synchronous browser errors without exposing details',async()=>{
    const f=fixture()
    f.open.mockImplementationOnce(()=>{throw new Error('private path')})
    expect(await f.launch()).toBe('failed')
    expect(await f.launch()).toBe('opened')
  })
})
