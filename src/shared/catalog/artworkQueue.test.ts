import { describe, expect, it, vi } from 'vitest'
import { ArtworkQueue } from './artworkQueue'

describe('artwork request queue', () => {
  it('limits concurrent work without dropping queued visible images', async () => {
    const queue = new ArtworkQueue(2,8)
    const callbacks: ((value:string|null)=>void)[] = []
    const load=vi.fn(()=>new Promise<string|null>(resolve=>callbacks.push(resolve)))
    const requests=['a','b','c','d'].map(key=>queue.acquire(key,load))
    await vi.waitFor(()=>expect(load).toHaveBeenCalledTimes(2))
    callbacks[0]('a'); callbacks[1]('b')
    await vi.waitFor(()=>expect(load).toHaveBeenCalledTimes(4))
    callbacks[2]('c'); callbacks[3]('d')
    expect(await Promise.all(requests.map(r=>r.result))).toEqual(['a','b','c','d'])
  })
  it('coalesces repeated cards and cancels abandoned queued requests', async () => {
    const queue=new ArtworkQueue(1,8)
    let finish!: (value:string|null)=>void
    const first=vi.fn(()=>new Promise<string|null>(r=>{finish=r}))
    const next=vi.fn(async()=> 'next')
    const a=queue.acquire('a',first), duplicate=queue.acquire('a',first)
    const abandoned=queue.acquire('b',next)
    const retained=queue.acquire('c',next)
    abandoned.release()
    await vi.waitFor(()=>expect(first).toHaveBeenCalledTimes(1))
    expect(await abandoned.result).toBeNull()
    a.release();finish('shared')
    expect(await duplicate.result).toBe('shared')
    expect(await retained.result).toBe('next')
    expect(next).toHaveBeenCalledTimes(1)
  })
  it('bounds queued work and recovers from a failed request', async () => {
    const queue=new ArtworkQueue(1,1)
    const first=queue.acquire('a',()=>Promise.reject(new Error('offline')))
    const excess=queue.acquire('b',async()=> 'b')
    expect(await excess.result).toBeNull()
    expect(await first.result).toBeNull()
    expect(await queue.acquire('b',async()=> 'b').result).toBe('b')
  })
})
