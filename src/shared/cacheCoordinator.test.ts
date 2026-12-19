import { describe, expect, it, vi } from 'vitest'
import { CacheMaintenance, type CacheTarget } from '../main/cacheMaintenance'

const token='12345678-1234-4abc-8abc-123456789abc'
function fixture() {
  let now=0, allowed=true
  const targets=new Map<string,CacheTarget>()
  for(const id of ['a','b']) {
    let size=100
    targets.set(id,{id,name:id,game:'game',identity:{},session:{getCacheSize:vi.fn(async()=>size),clearCache:vi.fn(async()=>{size=0})}})
  }
  const confirm=vi.fn(async()=>true), progress=vi.fn()
  const cache=new CacheMaintenance({resolve:id=>targets.get(id)??null,allowed:()=>allowed,confirm,progress,now:()=>now,token:()=>token})
  return {cache,targets,confirm,progress,advance:(ms:number)=>{now+=ms},deny:()=>{allowed=false}}
}
describe('cache maintenance coordinator',()=>{
  it('measures without clearing, reviews and clears exact selected targets once',async()=>{
    const f=fixture(), a=f.targets.get('a')!, b=f.targets.get('b')!
    expect(await f.cache.inspect(['a'])).toEqual([{id:'a',name:'a',game:'game',status:'measured',bytes:100}])
    expect(a.session.clearCache).not.toHaveBeenCalled()
    expect((await f.cache.prepare(['a']))?.token).toBe(token)
    expect(await f.cache.execute(token)).toEqual({status:'finished',results:[{id:'a',status:'cleared',before:100,after:0}]})
    expect(a.session.clearCache).toHaveBeenCalledTimes(1)
    expect(b.session.clearCache).not.toHaveBeenCalled()
    expect(await f.cache.execute(token)).toEqual({status:'stale'})
  })
  it('rejects expired, forged, unknown, changed and canceled reviews',async()=>{
    const f=fixture()
    expect(await f.cache.prepare(['foreign'])).toBeNull()
    await f.cache.prepare(['a'])
    expect(await f.cache.execute('forged')).toEqual({status:'stale'})
    f.advance(120_000)
    expect(await f.cache.execute(token)).toEqual({status:'stale'})
    await f.cache.prepare(['a'])
    f.targets.set('a',{...f.targets.get('a')!,identity:{}})
    expect(await f.cache.execute(token)).toEqual({status:'stale'})
    await f.cache.prepare(['a'])
    f.confirm.mockResolvedValueOnce(false)
    expect(await f.cache.execute(token)).toEqual({status:'canceled'})
    expect(f.targets.get('a')!.session.clearCache).not.toHaveBeenCalled()
  })
  it('invalidates whole selection before first clear if confirmation changed a target',async()=>{
    const f=fixture()
    await f.cache.prepare(['a','b'])
    f.confirm.mockImplementationOnce(async()=>{f.targets.delete('b');return true})
    expect(await f.cache.execute(token)).toEqual({status:'stale'})
    expect(f.targets.get('a')!.session.clearCache).not.toHaveBeenCalled()
  })
  it('holds target reservation across await; cancels only unattempted work',async()=>{
    const f=fixture(), a=f.targets.get('a')!, b=f.targets.get('b')!
    let release!:()=>void
    a.session.clearCache=vi.fn(()=>new Promise<void>(resolve=>{release=resolve}))
    await f.cache.prepare(['a','b'])
    const running=f.cache.execute(token)
    await vi.waitFor(()=>expect(release).toBeDefined())
    expect(f.cache.reserved('a')).toBe(true)
    expect(f.cache.reserved('b')).toBe(false)
    expect(await f.cache.execute(token)).toEqual({status:'busy'})
    f.cache.cancel()
    expect(f.cache.reserved('a')).toBe(true)
    release()
    expect(await running).toMatchObject({status:'finished',results:[{id:'a',status:'cleared'},{id:'b',status:'canceled'}]})
    expect(f.cache.reserved('a')).toBe(false)
    expect(b.session.clearCache).not.toHaveBeenCalled()
  })
  it('rechecks eligibility after size await and never calls clear on stale target',async()=>{
    const f=fixture(),a=f.targets.get('a')!
    await f.cache.prepare(['a'])
    a.session.getCacheSize=vi.fn(async()=>{f.targets.delete('a');return 100})
    expect(await f.cache.execute(token)).toEqual({status:'stale'})
    expect(a.session.clearCache).not.toHaveBeenCalled()
  })
  it('reports rejection and unavailable measurements independently; releases reservations',async()=>{
    const f=fixture(),a=f.targets.get('a')!,b=f.targets.get('b')!
    await f.cache.prepare(['a','b'])
    a.session.clearCache=vi.fn(async()=>{throw Error('native rejected')})
    b.session.getCacheSize=vi.fn().mockResolvedValueOnce(100).mockResolvedValueOnce(NaN)
    expect(await f.cache.execute(token)).toEqual({status:'finished',results:[{id:'a',status:'failed',before:100,after:null},{id:'b',status:'cleared',before:100,after:null}]})
    expect(f.cache.busy).toBe(false)
    expect(f.cache.reserved('a')).toBe(false)
  })
  it('returns unavailable on invalid size and never reviews it or zero',async()=>{
    const f=fixture(),a=f.targets.get('a')!
    a.session.getCacheSize=vi.fn(async()=>NaN)
    expect(await f.cache.inspect(['a'])).toMatchObject([{status:'unavailable',bytes:null}])
    expect(await f.cache.prepare(['a'])).toBeNull()
    a.session.getCacheSize=vi.fn(async()=>0)
    expect(await f.cache.prepare(['a'])).toBeNull()
  })
  it('cancels in-flight review on lifecycle invalidation and blocks when globally busy',async()=>{
    const f=fixture()
    await f.cache.prepare(['a'])
    f.confirm.mockImplementationOnce(async()=>{f.cache.cancel();return true})
    expect(await f.cache.execute(token)).toEqual({status:'stale'})
    f.deny()
    expect(await f.cache.prepare(['a'])).toBeNull()
    expect(f.targets.get('a')!.session.clearCache).not.toHaveBeenCalled()
  })
})
