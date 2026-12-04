import {describe,it,expect} from 'vitest'
import { makeSyntheticScenario,simulateRule } from './ruleSimulator'
import {parseDynamicDashboard} from './dynamicDashboard'
import {companionSections} from './companionLayout'
describe('PC5 offline simulator fixture and dashboard',()=>{
 it('only accepts exact v9 simulator section without new script or execution permissions',()=>{
  const v={version:9,provider:'pokeidle.simulator.v9',sections:['inventory','market','automation','simulator'],metrics:['trainer'],intervals:[1000,5000],defaultInterval:5000}
  expect(parseDynamicDashboard(JSON.stringify(v))).toEqual(v)
  expect(parseDynamicDashboard(JSON.stringify({...v,version:8}))).toBeNull()
  expect(parseDynamicDashboard(JSON.stringify({...v,execute:true}))).toBeNull()
  expect(companionSections(9)).toEqual(['dashboard','hunt','inventory','market','automation','simulator'])
  expect(companionSections(8)).not.toContain('simulator')
 })
 it('runs the fictional scenario independently of any game data',()=>{
  const rule={asset:'fixture-ball',currency:'gold',side:'buy',quantity:2,limitPrice:100,maxTotalGold:1000,maxTotalQuantity:10,feeBps:250,maxAgeMs:5000,cooldownMs:2000,maxActionsPerMinute:4} as const
  const s=makeSyntheticScenario(rule,{gold:2000,quantity:10})
  const r=simulateRule(s)
  expect(r.status).toBe('simulated')
  expect(r.audit.map(x=>x.reason)).toContain('duplicate')
  expect(r.audit.map(x=>x.reason)).toContain('stale')
  expect(r.audit.at(-1)?.reason).toBe('stopped')
  expect(r.totalQuantity).toBeGreaterThan(0)
  expect(simulateRule(s)).toEqual(r)
 })
})
