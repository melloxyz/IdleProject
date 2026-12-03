import { describe, expect, it, vi } from 'vitest'
import { LaunchReceipts, validLaunchId } from './launchReceipts'

const token='c9f68b9f-2db4-420f-a6c5-a617126bb5e5'
const another='c9f68b9f-2db4-420f-a6c5-a617126bb5e6'
describe('catalog launch receipts',()=>{
  it('applies the same confirmed operation once, ignoring property order',()=>{
    const receipts=new LaunchReceipts()
    const work=vi.fn()
    expect(receipts.run(token,{name:'A',referral:true},work)).toBe('applied')
    expect(receipts.run(token,{referral:true,name:'A'},work)).toBe('replayed')
    expect(work).toHaveBeenCalledTimes(1)
    expect(()=>receipts.run(token,{name:'B',referral:true},work)).toThrow()
    expect(work).toHaveBeenCalledTimes(1)
    expect(receipts.run(another,{name:'A',referral:true},work)).toBe('applied')
  })
  it('never repeats an operation whose commit outcome is uncertain',()=>{
    const receipts=new LaunchReceipts()
    const work=vi.fn(()=>{throw Error('native failure')})
    expect(()=>receipts.run(token,{name:'A'},work)).toThrow()
    expect(()=>receipts.run(token,{name:'A'},work)).toThrow()
    expect(work).toHaveBeenCalledTimes(1)
  })
  it('fails closed at capacity rather than evicting an accepted operation',()=>{
    const receipts=new LaunchReceipts(1)
    const work=vi.fn()
    receipts.run(token,{},work)
    expect(()=>receipts.run(another,{},work)).toThrow()
    expect(receipts.run(token,{},work)).toBe('replayed')
    expect(work).toHaveBeenCalledTimes(1)
  })
  it('accepts only bounded UUIDs',()=>{
    expect(validLaunchId(token)).toBe(true)
    for(const value of [null,{},'__proto__','x','a'.repeat(500)]) expect(validLaunchId(value)).toBe(false)
  })
})
