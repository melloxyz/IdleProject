export const HUNT_SAMPLE_TTL_MS=15_000
export type HuntActivity='hunting'|'idle'|'outside'|'disconnected'|'unknown'
export type HuntMetric=Readonly<{total:number|null;perHour:number|null}>
export type HuntSnapshot=Readonly<{
  status:'ready'|'partial'|'stale'|'unavailable'
  activity:HuntActivity
  elapsedSeconds:number|null
  trainer:HuntMetric
  pokemon:HuntMetric
  profit:HuntMetric
  kills:HuntMetric
  captures:HuntMetric
}>
export function huntSampleFresh(received:number,now:number):boolean{
  return Number.isFinite(received)&&Number.isFinite(now)&&received>=0&&now>=received&&now-received<HUNT_SAMPLE_TTL_MS
}
