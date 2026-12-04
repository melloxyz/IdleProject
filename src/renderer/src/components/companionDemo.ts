import type { CompanionHud } from '@shared/extensions/companion'
// Fixed illustrative values, never stored or fetched from a game account.
export const demoHud:CompanionHud=Object.freeze({
 status:'ready',level:42,gold:125000,xp:Object.freeze({current:1000,required:2500}),
 hunt:Object.freeze({status:'ready',activity:'hunting',elapsedSeconds:5400,
  trainer:Object.freeze({total:720000,perHour:480000}),
  pokemon:Object.freeze({total:450000,perHour:300000}),
  profit:Object.freeze({total:18000,perHour:12000}),
  kills:Object.freeze({total:360,perHour:240}),
  captures:Object.freeze({total:8,perHour:5.3})})
})
