import { describe, expect, it, vi } from 'vitest'
import { CapabilityBroker, type LiveAccount, type Authority } from '../../main/extensions/capabilityBroker'
const accountId = 'a0b1c2d3-e4f5-4678-9abc-0123456789ab'
const other = 'b0b1c2d3-e4f5-4678-9abc-0123456789ab'
const origin = 'https://game.example.invalid'
const digest = 'a'.repeat(64)
const id = 'example.reader'
function fixture() {
  let authority: Authority | null = { digest, origin, revision: 1, permissions: ['game.state.read'] }
  let live: LiveAccount | null = { origin, generation: 1 }
  const resolve = (extension: string, account: string) => extension === id && account === accountId ? authority : null
  const current = (account: string) => account === accountId ? live : null
  const read = vi.fn(async () => ({ level: 42, name: 'Fixture', token: 'never expose' }))
  const broker = new CapabilityBroker(resolve, current, read)
  return { broker, read, setAuthority: (a: Authority | null) => { authority = a }, setLive: (a: LiveAccount | null) => { live = a } }
}
describe('EE4 capability broker', () => {
  it('requires exact account, digest, origin and explicit read consent', () => {
    const f = fixture()
    expect(() => f.broker.open(id, other, digest)).toThrow()
    expect(() => f.broker.open(id, accountId, 'b'.repeat(64))).toThrow()
    f.setAuthority({ digest, origin, revision: 1, permissions: ['panel.render'] })
    expect(() => f.broker.open(id, accountId, digest)).toThrow()
    f.setAuthority(null)
    expect(() => f.broker.open(id, accountId, digest)).toThrow()
  })
  it('projects only bounded explicitly allowed fields, no raw data', async () => {
    const f = fixture(), lease = f.broker.open(id, accountId, digest)
    expect(await f.broker.read(lease)).toEqual({ level: 42, name: 'Fixture' })
    expect(f.read).toHaveBeenCalledWith({ accountId, origin, generation: 1 }, expect.any(AbortSignal))
    expect(() => f.broker.open(id, accountId, digest)).toThrow()
    f.broker.close(lease)
    await expect(f.broker.read(lease)).rejects.toThrow()
  })
  it('rejects forged lease and invalid output', async () => {
    const f = fixture(), lease = f.broker.open(id, accountId, digest)
    await expect(f.broker.read({ ...lease })).rejects.toThrow()
    f.read.mockResolvedValueOnce({ level: -1, name: 'bad', token: 'secret' })
    await expect(f.broker.read(lease)).rejects.toThrow()
    f.read.mockResolvedValueOnce({ level: 1, name: 'x'.repeat(81), token: '' })
    await expect(f.broker.read(lease)).rejects.toThrow()
  })
  it('revokes stale generations, origins, digests and registry revisions', async () => {
    for (const mutate of [
      (f: ReturnType<typeof fixture>) => f.setLive({ origin, generation: 2 }),
      (f: ReturnType<typeof fixture>) => f.setLive({ origin: 'https://other.invalid', generation: 1 }),
      (f: ReturnType<typeof fixture>) => f.setLive(null),
      (f: ReturnType<typeof fixture>) => f.setAuthority({ digest, origin, revision: 2, permissions: ['game.state.read'] }),
      (f: ReturnType<typeof fixture>) => f.setAuthority(null)
    ]) {
      const f = fixture(), lease = f.broker.open(id, accountId, digest)
      mutate(f)
      await expect(f.broker.read(lease)).rejects.toThrow()
      expect(f.read).not.toHaveBeenCalled()
    }
  })
  it('discards pending results on revoke, aborts provider and prevents concurrent reads', async () => {
    const f = fixture()
    let finish!: (value: {level:number;name:string;token:string}) => void
    f.read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const lease = f.broker.open(id, accountId, digest)
    const pending = f.broker.read(lease)
    const rejected = expect(pending).rejects.toThrow()
    await expect(f.broker.read(lease)).rejects.toThrow()
    f.broker.revokeAccount(accountId)
    expect(f.read.mock.calls[0]).toBeDefined()
    finish({ level: 1, name: 'late', token: '' })
    await rejected
    await expect(f.broker.read(lease)).rejects.toThrow()
  })
  it('times out a stuck provider and invalidates the lease', async () => {
    vi.useFakeTimers()
    try {
      const f = fixture(), lease = f.broker.open(id, accountId, digest)
      f.read.mockImplementationOnce(() => new Promise(() => undefined))
      const rejected = expect(f.broker.read(lease)).rejects.toThrow('extension-access-denied')
      await vi.advanceTimersByTimeAsync(2000)
      await rejected
      await expect(f.broker.read(lease)).rejects.toThrow()
      expect(vi.getTimerCount()).toBe(0)
    } finally { vi.useRealTimers() }
  })
  it('reclaims all stale leases before enforcing the global cap', async () => {
    let revision=1
    const broker=new CapabilityBroker(()=>({digest,origin,revision,permissions:['game.state.read']}),()=>({origin,generation:1}),async()=>({name:'Synthetic',level:1}))
    const leases=Array.from({length:64},(_,i)=>broker.open('example.reader'+i,accountId,digest))
    expect(()=>broker.open('example.extra',accountId,digest)).toThrow()
    revision++
    const lease=broker.open('example.extra',accountId,digest)
    await expect(broker.read(lease)).resolves.toEqual({name:'Synthetic',level:1})
    await expect(broker.read(leases[0])).rejects.toThrow()
  })
  it('rechecks authorization after awaited read', async () => {
    const f = fixture(), lease = f.broker.open(id, accountId, digest)
    f.read.mockImplementationOnce(async () => {
      f.setAuthority(null)
      return { level: 1, name: 'late', token: '' }
    })
    await expect(f.broker.read(lease)).rejects.toThrow()
  })
})
