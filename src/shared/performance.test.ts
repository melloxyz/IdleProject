import { describe, expect, it } from 'vitest'
import { sameRect, sameStageReport, sameOrder, shouldSampleMetrics } from './performance'
import { emptySnapshot, applyAction } from './workspace'
import type { StageReport } from './types'
const rect={x:0,y:0,width:800,height:600}
const report:StageReport={stage:rect,overlayOpen:false,chromeEditable:false,panels:[{accountId:'a',frame:rect,marquee:rect,contents:rect}]}
describe('core performance invariants',()=>{
  it('deduplicates identical geometry but not overlay, focus or stacking changes',()=>{
    expect(sameStageReport(report,structuredClone(report))).toBe(true)
    expect(sameStageReport(report,{...report,overlayOpen:true})).toBe(false)
    expect(sameStageReport(report,{...report,chromeEditable:true})).toBe(false)
    expect(sameStageReport(report,{...report,panels:[]})).toBe(false)
    expect(sameStageReport(report,{...report,panels:[{...report.panels[0],contents:{...rect,x:1}}]})).toBe(false)
    expect(sameRect(null,rect)).toBe(false)
  })
  it('compares native stacking by identity and sequence',()=>{
    const a={},b={}
    expect(sameOrder([a,b],[a,b])).toBe(true)
    expect(sameOrder([a,b],[b,a])).toBe(false)
    expect(sameOrder([a],[a,b])).toBe(false)
  })
  it('skips UI sampling only when no visible responsive shell exists',()=>{
    expect(shouldSampleMetrics(true,false,false)).toBe(true)
    expect(shouldSampleMetrics(false,false,false)).toBe(false)
    expect(shouldSampleMetrics(true,true,false)).toBe(false)
    expect(shouldSampleMetrics(true,false,true)).toBe(false)
  })
  it('retains reducer identity for repeated activation and scalar preferences',()=>{
    let s=applyAction(emptySnapshot(),{type:'tab/create',id:'t',name:'Game',baseUrl:'https://example.com'})
    s=applyAction(s,{type:'account/create',id:'a',tabId:'t'})
    s=applyAction(s,{type:'account/activate',id:'a'})
    expect(applyAction(s,{type:'account/activate',id:'a'})).toBe(s)
    expect(applyAction(s,{type:'account/setMuted',id:'a',muted:s.accounts.a.muted})).toBe(s)
    expect(applyAction(s,{type:'account/setZoom',id:'a',zoomFactor:s.accounts.a.zoomFactor})).toBe(s)
    expect(applyAction(s,{type:'account/setStatus',id:'a',status:s.accounts.a.status})).toBe(s)
    expect(applyAction(s,{type:'account/setMuted',id:'a',muted:!s.accounts.a.muted})).not.toBe(s)
  })
})
