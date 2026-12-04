import { describe,expect,it } from 'vitest'
import { simulateRule } from './ruleSimulator'
const rule={asset:'fixture-ball',currency:'gold',side:'buy',quantity:2,limitPrice:100,maxTotalGold:500,maxTotalQuantity:6,feeBps:250,maxAgeMs:5000,cooldownMs:1000,maxActionsPerMinute:2}
const initial={gold:1000,quantity:0}
const quote=(id:string,at:number,extra:Record<string,unknown>={})=>({kind:'quote',id,at,observedAt:at,asset:'fixture-ball',currency:'gold',complete:true,unitPrice:90,availableQuantity:10,...extra})
const scenario=(events:unknown[],patch:Record<string,unknown>={})=>({source:'synthetic',rule,initial,events,...patch})
describe('PC5 offline simulator',()=>{
 it('calculates integer fee, balance, quantity and simulated audit without executing orders',()=>{
  const r=simulateRule(scenario([quote('q1',1000)]))
  expect(r).toMatchObject({status:'simulated',gold:815,quantity:2,totalGold:185,totalQuantity:2,audit:[{reason:'simulated',gross:180,fee:5,net:185}]})
 })
 it('does not duplicate an observation, respects cooldown and rolling rate',()=>{
  const r=simulateRule(scenario([quote('q1',1000),quote('q1',2000),quote('q2',2500),quote('q3',2600),quote('q4',5000)],{rule:{...rule,cooldownMs:2000,maxTotalGold:1000}}))
  expect(r.audit.map(x=>x.reason)).toEqual(['simulated','duplicate','cooldown','cooldown','simulated'])
  const rate=simulateRule(scenario([quote('a',1000),quote('b',3000),quote('c',5000)],{rule:{...rule,maxTotalGold:1000,maxActionsPerMinute:1}}))
  expect(rate.audit.map(x=>x.reason)).toEqual(['simulated','rate-limit','rate-limit'])
 })
 it('blocks stale, incomplete, future, wrong asset, wrong currency and unavailable quantity',()=>{
  const r=simulateRule(scenario([quote('a',10000,{observedAt:0}),quote('b',11000,{complete:false}),quote('c',12000,{observedAt:12001}),quote('d',13000,{asset:'other'}),quote('e',14000,{currency:'gems'}),quote('f',15000,{availableQuantity:1}),quote('g',16000,{unitPrice:101})]))
  expect(r.audit.map(x=>x.reason)).toEqual(['stale','incomplete','stale','scope','scope','liquidity','price'])
  expect(r.gold).toBe(1000)
 })
 it('applies budget and quantity caps, with no partial fills',()=>{
  const r=simulateRule(scenario([quote('a',1000),quote('b',3000),quote('c',5000)],{rule:{...rule,maxActionsPerMinute:3}}))
  expect(r.audit.map(x=>x.reason)).toEqual(['simulated','simulated','budget'])
  expect(simulateRule(scenario([quote('a',1000),quote('b',3000)],{rule:{...rule,maxTotalQuantity:2}})).audit.map(x=>x.reason)).toEqual(['simulated','quantity-cap'])
  expect(simulateRule(scenario([quote('a',1000)],{initial:{gold:184,quantity:0}})).audit[0].reason).toBe('balance')
 })
 it('simulates sell proceeds minus fee, never sells nonexistent inventory',()=>{
  const r=simulateRule(scenario([quote('a',1000,{unitPrice:110}),quote('b',3000,{unitPrice:110})],{rule:{...rule,side:'sell'},initial:{gold:0,quantity:2}}))
  expect(r).toMatchObject({gold:214,quantity:0,totalGold:220,audit:[{reason:'simulated',gross:220,fee:6,net:214},{reason:'inventory'}]})
 })
 it('emergency stop latches for the rest of the run',()=>{
  const r=simulateRule(scenario([quote('a',1000),{kind:'stop',at:2000},quote('b',3000)]))
  expect(r.audit.map(x=>x.reason)).toEqual(['simulated','stopped','stopped'])
  expect(r.stopped).toBe(true)
 })
 it('rejects invalid scenarios before any simulation',()=>{
  for(const s of [null,scenario([],{source:'live'}),scenario([],{rule:{...rule,feeBps:-1}}),scenario([],{rule:{...rule,quantity:0}}),scenario([],{rule:{...rule,currency:'gems'}}),scenario([quote('a',2000),quote('b',1000)]),scenario([quote('a',1000,{unitPrice:NaN})]),scenario([quote('a',1000,{extra:'x'})]),scenario(Array.from({length:501},(_,i)=>quote(String(i),i)))])expect(simulateRule(s)).toMatchObject({status:'invalid',audit:[]})
 })
 it('keeps runs independent and reproducible',()=>{
  const s=scenario([quote('a',1000)])
  expect(simulateRule(s)).toEqual(simulateRule(s))
  expect(s.initial).toEqual(initial)
 })
})
