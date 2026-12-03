import { describe, expect, it, vi } from 'vitest'
import { PROBE_URL, permitsProbeRequest, withProbeDeadline, probePartition, probeCsp } from './isolationPolicy'

describe('EE3 fixture-only isolation policy', () => {
  it('uses an ephemeral namespace disjoint from game partitions', () => {
    const a = 'a0b1c2d3-e4f5-4678-9abc-0123456789ab'
    expect(probePartition(a)).toBe('idleproject-extension-probe-' + a)
    expect(() => probePartition('persist:idleproject-account-x')).toThrow()
    expect(() => probePartition('../probe')).toThrow()
  })
  it.each(['https://evil.invalid/', PROBE_URL + '?x=1', PROBE_URL + '#x', 'http://extension.invalid/', 'file:///secret', 'data:text/html,hello', 'ws://127.0.0.1/'])('rejects non-fixture URL %s', url => {
    expect(permitsProbeRequest(url, 'mainFrame', true)).toBe(false)
  })
  it('allows only initial exact top-level document and denies subresources or repeat', () => {
    expect(permitsProbeRequest(PROBE_URL, 'mainFrame', true)).toBe(true)
    expect(permitsProbeRequest(PROBE_URL, 'mainFrame', false)).toBe(false)
    for (const type of ['xhr', 'webSocket', 'script', 'subFrame', 'image', 'other']) {
      expect(permitsProbeRequest(PROBE_URL, type, true)).toBe(false)
    }
  })
  it('restricts network, workers, scripts, frames, forms and base URL', () => {
    for (const rule of ["default-src 'none'", "connect-src 'none'", "worker-src 'none'", "script-src 'none'", "frame-src 'none'", "form-action 'none'", "base-uri 'none'"]) expect(probeCsp).toContain(rule)
  })
  it('clears timer on success and on rejection', async () => {
    vi.useFakeTimers()
    try {
      const stop = vi.fn()
      expect(await withProbeDeadline(Promise.resolve(1), 10, stop)).toBe(1)
      await expect(withProbeDeadline(Promise.reject(new Error('fault')), 10, stop)).rejects.toThrow('fault')
      expect(vi.getTimerCount()).toBe(0)
      expect(stop).not.toHaveBeenCalled()
    } finally { vi.useRealTimers() }
  })
  it('terminates a pending probe once on deadline', async () => {
    vi.useFakeTimers()
    try {
      const stop = vi.fn()
      const p = withProbeDeadline(new Promise(() => undefined), 10, stop)
      const assertion = expect(p).rejects.toThrow('extension-probe-timeout')
      await vi.advanceTimersByTimeAsync(10)
      await assertion
      expect(stop).toHaveBeenCalledOnce()
      expect(vi.getTimerCount()).toBe(0)
    } finally { vi.useRealTimers() }
  })
})
