import { describe, expect, it } from 'vitest'
import { privacyEvidence, scanPrivacyMarkers, privacyRepresentations } from './privacyEvidence'

describe('AS2 bounded synthetic privacy evidence', () => {
  const marker = 'AS2-fixture-01+/%"\\x'
  it('detects raw, percent, JSON escaped and base64 representations without returning values', () => {
    const forms = [marker, encodeURIComponent(marker), JSON.stringify(marker).slice(1,-1), Buffer.from(marker).toString('base64'), Buffer.from(marker).toString('base64url')]
    for (const value of forms) {
      const result = scanPrivacyMarkers([{ id: 'workspace', content: 'before '+value+' after' }], [marker])
      expect(result).toEqual({ ok: false, checks: [{ id: 'workspace', status: 'fail' }] })
      expect(JSON.stringify(result).includes(marker)).toBe(false)
    }
  })
  it('rejects missing, duplicate, short or oversized markers and sinks', () => {
    for (const values of [[], ['x'], [marker,marker], ['a'.repeat(257)]]) {
      expect(scanPrivacyMarkers([{id:'workspace',content:'ordinary'}], values).ok).toBe(false)
    }
    expect(scanPrivacyMarkers([], [marker]).ok).toBe(false)
    expect(scanPrivacyMarkers([{id:'workspace',content:'ok'},{id:'workspace',content:'ok'}], [marker]).ok).toBe(false)
    expect(scanPrivacyMarkers([{id:'unknown-private-value',content:'ok'}], [marker]).ok).toBe(false)
    expect(scanPrivacyMarkers([{id:'workspace',content:'x'.repeat(8*1024*1024+1)}], [marker]).ok).toBe(false)
  })
  it('reports only fixed sink names, accepts non-secret text and distinct markers', () => {
    const result=scanPrivacyMarkers([{id:'workspace',content:'theme=dark'},{id:'diagnostics',content:Buffer.from('safe-event')}], [marker,'AS2-fixture-02-unique'])
    expect(result.ok).toBe(true)
    expect(result.checks).toEqual([{id:'workspace',status:'pass'},{id:'diagnostics',status:'pass'}])
    expect(privacyRepresentations(marker).includes(encodeURIComponent(marker))).toBe(true)
  })
  it('requires every privacy group exactly once and distinguishes unexecuted and failed checks', () => {
    const complete=Array.from({length:16},(_,i)=>'PRIV-'+String(i+1).padStart(2,'0'))
    expect(privacyEvidence(complete).ok).toBe(true)
    expect(privacyEvidence(complete.slice(0,15)).checks.at(-1)?.status).toBe('not-run')
    expect(privacyEvidence([...complete,complete[0]]).ok).toBe(false)
    expect(privacyEvidence([...complete,'unknown-private-value']).ok).toBe(false)
    expect(privacyEvidence(complete.slice(0,1),{id:'PRIV-02',status:'fail'}).checks[1].status).toBe('fail')
    expect(privacyEvidence(complete,{id:'PRIV-01',status:'error'}).ok).toBe(false)
    expect(JSON.stringify(privacyEvidence(['unknown-private-value'])).includes('unknown-private-value')).toBe(false)
  })
})
