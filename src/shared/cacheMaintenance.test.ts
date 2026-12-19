import { describe, expect, it } from 'vitest'
import { cacheBytes, cacheDelta, cacheSelection, validCacheToken, MAX_CACHE_ACCOUNTS } from './cacheMaintenance'

describe('cache maintenance contract', () => {
  it('accepts only bounded unique safe account IDs, never arbitrary paths', () => {
    expect(cacheSelection(['a','b'])).toEqual(['a','b'])
    for (const value of [null,{},[],['a','a'],['../a'],['constructor'],['persist:idleproject-account-a'],[42],Array.from({length:MAX_CACHE_ACCOUNTS+1},(_,i)=>'a'+i)]) {
      expect(cacheSelection(value)).toBeNull()
    }
    const ids=['a']
    const copy=cacheSelection(ids)
    ids.push('b')
    expect(copy).toEqual(['a'])
  })
  it('distinguishes real zero, unavailable and signed observed change', () => {
    expect(cacheBytes(0)).toBe(0)
    expect(cacheBytes(1024)).toBe(1024)
    for(const value of [null, undefined, '0', -1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER+1]) expect(cacheBytes(value)).toBeNull()
    expect(cacheDelta(1024,0)).toBe(1024)
    expect(cacheDelta(0,1024)).toBe(-1024)
    expect(cacheDelta(1024,null)).toBeNull()
  })
  it('accepts only opaque UUID review tokens', () => {
    expect(validCacheToken('12345678-1234-4abc-8abc-123456789abc')).toBe(true)
    for(const value of [null,{},'a','12345678-1234-4abc-7abc-123456789abc','12345678-1234-4abc-8abc-123456789abc/']) expect(validCacheToken(value)).toBe(false)
  })
})
