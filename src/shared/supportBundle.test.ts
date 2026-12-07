import { describe, expect, it } from 'vitest'
import { collectReportEvents, redactReportText, buildSupportReport, serializeSupportReport, REPORT_LIMITS } from './supportBundle'
import { emptySupportDraft } from './support'

const now = new Date('2026-12-07T10:30:00.000Z')
const at = '2026-12-07T10:00:00.000Z'
const event = (extra: Record<string, unknown> = {}) => JSON.stringify({at,event:'game-load-failed',...extra})
describe('F3 support bundle privacy contract', () => {
  it('projects only known diagnostic fields; rederives identifiers and severity', () => {
    expect(collectReportEvents([event({diagnosticId:'fake',severity:'fatal',code:-105,url:'https://secret.invalid',accountId:'private',token:'secret'})],now)).toEqual([
      {at,event:'game-load-failed',diagnosticId:'GAME-001',severity:'warning',code:-105}
    ])
  })
  it('drops malformed, unknown, oversized, stale and future entries and ignores invalid codes', () => {
    expect(collectReportEvents(['{bad','null',event({event:'__proto__'}),event({at:'2026-02-30T10:00:00.000Z'}),event({at:'2026-12-06T10:29:59.000Z'}),event({at:'2026-12-07T10:30:01.000Z'}),event({extra:'x'.repeat(5000)}),event({code:65537})],now)).toEqual([{at,event:'game-load-failed',diagnosticId:'GAME-001',severity:'warning'}])
  })
  it('keeps only the latest fifty events in deterministic chronological order', () => {
    const rows=Array.from({length:60},(_,i)=>event({at:new Date(now.getTime()-i*1000).toISOString(),code:i}))
    const result=collectReportEvents(rows,now)
    expect(result).toHaveLength(50)
    expect(result.map(x=>x.code)).toEqual(Array.from({length:50},(_,i)=>49-i))
  })
  it('redacts recognizable secrets, addresses and paths without retaining originals', () => {
    const result=redactReportText('Visit https://example.invalid/?token=secret123; mail user@example.invalid; IP 192.0.2.10; path C:\\Users\\Alice\\private.txt; token=abc123; Bearer secretJWT; cookie=sessionPrivate')
    for(const secret of ['example.invalid','secret123','user@example.invalid','192.0.2.10','Alice','private.txt','abc123','secretJWT','sessionPrivate'])expect(result.text).not.toContain(secret)
    expect(result.replacements).toBeGreaterThanOrEqual(7)
  })
  it('does not collect optional data unless explicitly selected', () => {
    const draft={...emptySupportDraft('bug'),summary:'Game fails',description:'Blank screen'}
    const report=buildSupportReport({draft,selection:{},metadata:{version:'0.4.27',platform:'win32',arch:'x64'},events:[event()],context:{id:'GAME-001',observedAt:at}},now)
    expect(report).toEqual({schemaVersion:1,kind:'bug',summary:'Game fails',description:'Blank screen',redactions:0})
  })
  it('exports selected sanitized fields only and validates bounds', () => {
    const draft={...emptySupportDraft('bug'),summary:'Game fails',description:'token=privateSecret',steps:'Open game'}
    const report=buildSupportReport({draft,selection:{metadata:true,events:true},metadata:{version:'0.4.27',platform:'win32',arch:'x64',username:'Alice'},events:[event({url:'https://private.invalid'})],extra:'hidden'},now)
    expect(report?.metadata).toEqual({version:'0.4.27',platform:'win32',arch:'x64'})
    expect(report?.events).toHaveLength(1)
    const json=serializeSupportReport(report,'json')
    expect(json).not.toContain('privateSecret')
    expect(json).not.toContain('Alice')
    expect(json).not.toContain('private.invalid')
    expect(json).not.toContain('hidden')
    expect(new TextEncoder().encode(json!).length).toBeLessThanOrEqual(REPORT_LIMITS.bytes)
    expect(serializeSupportReport({...report,hidden:'secret'},'json')).toBeNull()
    expect(serializeSupportReport({...report,description:'x'.repeat(70000)},'text')).toBeNull()
  })
  it('redacts compact authorization headers and invisible controls', () => {
    const result=redactReportText('authorization:Bearer privateToken; authorization=Basic privateValue; a\u0000b\u202ec')
    expect(result.text).not.toContain('privateToken')
    expect(result.text).not.toContain('privateValue')
    expect(result.text).not.toContain('\u0000')
    expect(result.text).not.toContain('\u202e')
    expect(result.replacements).toBe(4)
  })
  it('only includes a known noninformational diagnostic context on explicit opt-in', () => {
    const draft={...emptySupportDraft('bug'),summary:'Title',description:'Detail'}
    const base={draft,selection:{context:true}}
    expect(buildSupportReport({...base,context:{id:'GAME-001',observedAt:at,accountId:'private'}},now)?.context).toEqual({id:'GAME-001',observedAt:at})
    expect(buildSupportReport({...base,context:{id:'CORE-010',observedAt:at}},now)?.context).toBeUndefined()
  })
  it('rejects invalid draft, unknown selection flags and nonboolean opt-in', () => {
    const draft={...emptySupportDraft('other'),summary:'Title',description:'Detail'}
    expect(buildSupportReport({draft:emptySupportDraft('bug'),selection:{}},now)).toBeNull()
    expect(buildSupportReport({draft,selection:{workspace:true}},now)).toBeNull()
    expect(buildSupportReport({draft,selection:{events:'yes'}},now)).toBeNull()
  })
})
