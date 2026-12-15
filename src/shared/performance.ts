import type { Rect, StageReport } from './types'

export function sameRect(a: Rect | null, b: Rect): boolean {
  return Boolean(a && a.x===b.x && a.y===b.y && a.width===b.width && a.height===b.height)
}
export function sameOrder<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length===b.length && a.every((item,i)=>item===b[i])
}
export function sameStageReport(a: StageReport | null,b: StageReport): boolean {
  return Boolean(a && a.overlayOpen===b.overlayOpen && a.chromeEditable===b.chromeEditable &&
    sameRect(a.stage,b.stage) && a.panels.length===b.panels.length &&
    a.panels.every((p,i)=>{
      const q=b.panels[i]
      return p.accountId===q.accountId && sameRect(p.frame,q.frame) && sameRect(p.marquee,q.marquee) && sameRect(p.contents,q.contents)
    }))
}
export function shouldSampleMetrics(visible:boolean,minimized:boolean,crashed:boolean):boolean {
  return visible && !minimized && !crashed
}

/** One scheduler tick; never collect or emit for an ineligible shell. */
export function runMetricsTick<T>(eligible:()=>boolean,collect:()=>T,send:(payload:T)=>void,pause:()=>void):boolean {
  if(!eligible()){pause();return false}
  const payload=collect()
  if(!eligible()){pause();return false}
  send(payload)
  return true
}
