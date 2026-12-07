import { describe, expect, it } from 'vitest'
import { createSupportContext, supportMetadata, reviewSupportDraft, emptySupportDraft, hasSupportDraft } from './support'

describe('F2 support draft', () => {
  it('requires a trimmed summary and description for every category', () => {
    for (const kind of ['bug','suggestion','other'] as const) {
      const draft=emptySupportDraft(kind)
      expect(reviewSupportDraft(draft)).toBeNull()
      expect(reviewSupportDraft({...draft,summary:'  Example  ',description:'  Details  '})).toEqual({kind,summary:'Example',description:'Details'})
    }
  })
  it('enforces bounds and rejects unexpected categories and nonstrings', () => {
    const draft=emptySupportDraft('bug')
    expect(reviewSupportDraft({...draft,summary:'x'.repeat(121),description:'ok'})).toBeNull()
    expect(reviewSupportDraft({...draft,summary:'ok',description:'x'.repeat(2001)})).toBeNull()
    expect(reviewSupportDraft({...draft,summary:'ok',description:'ok',steps:'x'.repeat(2001)})).toBeNull()
    expect(reviewSupportDraft({...draft,kind:'invalid'})).toBeNull()
    expect(reviewSupportDraft({...draft,summary:123,description:'ok'})).toBeNull()
    expect(reviewSupportDraft(null)).toBeNull()
  })
  it('only includes optional bug fields when meaningful, and never copies arbitrary fields', () => {
    const draft={...emptySupportDraft('bug'),summary:'ok',description:'details',expected:' expected ',steps:'  ',accountId:'private'}
    expect(reviewSupportDraft(draft)).toEqual({kind:'bug',summary:'ok',description:'details',expected:'expected'})
    expect(reviewSupportDraft({...draft,kind:'other'})).toEqual({kind:'other',summary:'ok',description:'details'})
    expect(hasSupportDraft(emptySupportDraft('bug'))).toBe(false)
    expect(hasSupportDraft({...emptySupportDraft('bug'),steps:'step'})).toBe(true)
  })
  it('projects only allowlisted actionable diagnostic codes, not raw event details', () => {
    expect(createSupportContext('game-load-failed',new Date(0))).toEqual({id:'GAME-001',recovery:'retry-game',observedAt:new Date(0).toISOString()})
    expect(createSupportContext('game-recovered')).toBeNull()
    expect(createSupportContext('https://private.test/?token=secret')).toBeNull()
    expect(createSupportContext({event:'game-crash',accountId:'secret'})).toBeNull()
    expect(createSupportContext('ipc-rejected',new Date(NaN))).toBeNull()
  })
  it('allowlists minimal runtime metadata and rejects malformed values', () => {
    expect(supportMetadata({version:'0.4.25',platform:'win32',arch:'x64',hostname:'secret',path:'secret'})).toEqual({version:'0.4.25',platform:'win32',arch:'x64'})
    expect(supportMetadata({version:'0.4.25',platform:'win32',arch:'unknown'})).toEqual({version:'0.4.25',platform:'win32'})
    expect(supportMetadata({version:'secret URL',platform:'secret',arch:'secret'})).toEqual({})
    expect(supportMetadata(null)).toEqual({})
  })
})
