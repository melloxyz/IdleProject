import { describe, expect, it, vi } from 'vitest'
import { runMetricsTick, shouldSampleMetrics } from './performance'

describe('single metrics tick',()=>{
  it('never collects or sends for hidden, minimized or crashed shells',()=>{
    for(const flags of [[false,false,false],[true,true,false],[true,false,true]] as const){
      const collect=vi.fn(()=>42), send=vi.fn(), pause=vi.fn()
      expect(runMetricsTick(()=>shouldSampleMetrics(flags[0],flags[1],flags[2]),collect,send,pause)).toBe(false)
      expect(collect).not.toHaveBeenCalled()
      expect(send).not.toHaveBeenCalled()
      expect(pause).toHaveBeenCalledOnce()
    }
  })
  it('rechecks shell eligibility after collection before emitting',()=>{
    let eligible=true
    const collect=vi.fn(()=>{eligible=false;return 42}),send=vi.fn(),pause=vi.fn()
    expect(runMetricsTick(()=>eligible,collect,send,pause)).toBe(false)
    expect(collect).toHaveBeenCalledOnce()
    expect(send).not.toHaveBeenCalled()
    expect(pause).toHaveBeenCalledOnce()
  })
  it('collects and emits once when eligible',()=>{
    const collect=vi.fn(()=>42),send=vi.fn(),pause=vi.fn()
    expect(runMetricsTick(()=>true,collect,send,pause)).toBe(true)
    expect(collect).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledExactlyOnceWith(42)
    expect(pause).not.toHaveBeenCalled()
  })
})
