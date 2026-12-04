// PC5.1: deterministic, offline-only rule evaluation. No IO, game transport,
// account identifiers, wall clock, timers, or executable order instructions.
const MAX_GOLD=1_000_000_000_000
const MAX_QUANTITY=1_000_000
const MAX_EVENTS=500
export type RuleSide='buy'|'sell'
export type SimulationReason='simulated'|'duplicate'|'cooldown'|'rate-limit'|'stale'|'incomplete'|'scope'|'liquidity'|'price'|'budget'|'quantity-cap'|'balance'|'inventory'|'capacity'|'stopped'
export type SimulationRule=Readonly<{asset:string;currency:'gold';side:RuleSide;quantity:number;limitPrice:number;maxTotalGold:number;maxTotalQuantity:number;feeBps:number;maxAgeMs:number;cooldownMs:number;maxActionsPerMinute:number}>
type Quote=Readonly<{kind:'quote';id:string;at:number;observedAt:number;asset:string;currency:string;complete:boolean;unitPrice:number|null;availableQuantity:number|null}>
type Stop=Readonly<{kind:'stop';at:number}>
type Initial=Readonly<{gold:number;quantity:number}>
export type SyntheticScenario=Readonly<{source:'synthetic';rule:SimulationRule;initial:Initial;events:readonly (Quote|Stop)[]}>
export type SimulationAudit=Readonly<{at:number;observationId:string|null;reason:SimulationReason;gross?:number;fee?:number;net?:number}>
export type SimulationResult=Readonly<{status:'simulated'|'invalid';gold:number|null;quantity:number|null;totalGold:number;totalQuantity:number;stopped:boolean;audit:readonly SimulationAudit[]}>
function exact(raw:unknown,keys:readonly string[]):raw is Record<string,unknown>{
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Reflect.ownKeys(raw).length!==keys.length)return false
 return keys.every(k=>{const d=Object.getOwnPropertyDescriptor(raw,k);return !!d&&Object.hasOwn(d,'value')})
}
function integer(v:unknown,min:number,max:number):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max}
function identifier(v:unknown):v is string{return typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,79}$/.test(v)}
function ruleValid(r:unknown):r is SimulationRule{
 return exact(r,['asset','currency','side','quantity','limitPrice','maxTotalGold','maxTotalQuantity','feeBps','maxAgeMs','cooldownMs','maxActionsPerMinute'])&&
 identifier(r.asset)&&r.currency==='gold'&&(r.side==='buy'||r.side==='sell')&&integer(r.quantity,1,MAX_QUANTITY)&&integer(r.limitPrice,1,MAX_GOLD)&&
 integer(r.maxTotalGold,1,MAX_GOLD)&&integer(r.maxTotalQuantity,1,MAX_QUANTITY)&&integer(r.feeBps,0,10_000)&&integer(r.maxAgeMs,1,60_000)&&integer(r.cooldownMs,0,600_000)&&integer(r.maxActionsPerMinute,1,60)
}
function eventValid(v:unknown):v is Quote|Stop{
 if(exact(v,['kind','at']))return v.kind==='stop'&&integer(v.at,0,Number.MAX_SAFE_INTEGER)
 return exact(v,['kind','id','at','observedAt','asset','currency','complete','unitPrice','availableQuantity'])&&v.kind==='quote'&&identifier(v.id)&&integer(v.at,0,Number.MAX_SAFE_INTEGER)&&integer(v.observedAt,0,Number.MAX_SAFE_INTEGER)&&identifier(v.asset)&&identifier(v.currency)&&typeof v.complete==='boolean'&&(v.unitPrice===null||integer(v.unitPrice,1,MAX_GOLD))&&(v.availableQuantity===null||integer(v.availableQuantity,0,MAX_QUANTITY))
}
function scenarioValid(s:unknown):s is SyntheticScenario{
 if(!exact(s,['source','rule','initial','events'])||s.source!=='synthetic'||!ruleValid(s.rule)||!exact(s.initial,['gold','quantity'])||!integer(s.initial.gold,0,MAX_GOLD)||!integer(s.initial.quantity,0,MAX_QUANTITY)||!Array.isArray(s.events)||s.events.length>MAX_EVENTS)return false
 let previous=-1
 for(const e of s.events){if(!eventValid(e)||e.at<previous)return false;previous=e.at}
 return true
}
const INVALID:SimulationResult=Object.freeze({status:'invalid',gold:null,quantity:null,totalGold:0,totalQuantity:0,stopped:true,audit:Object.freeze([])})
export function simulateRule(input:unknown):SimulationResult{
 if(!scenarioValid(input))return INVALID
 const {rule,initial,events}=input
 let gold=initial.gold,quantity=initial.quantity,totalGold=0,totalQuantity=0,stopped=false,lastAction:number|null=null
 const seen=new Set<string>(),times:number[]=[],audit:SimulationAudit[]=[]
 for(const event of events){
  const record=(reason:SimulationReason,amounts?:{gross:number;fee:number;net:number})=>audit.push(Object.freeze({at:event.at,observationId:event.kind==='quote'?event.id:null,reason,...amounts}))
  if(event.kind==='stop'){stopped=true;record('stopped');continue}
  if(stopped){record('stopped');continue}
  if(seen.has(event.id)){record('duplicate');continue}
  seen.add(event.id)
  if(event.asset!==rule.asset||event.currency!==rule.currency){record('scope');continue}
  if(event.observedAt>event.at||event.at-event.observedAt>rule.maxAgeMs){record('stale');continue}
  if(!event.complete||event.unitPrice===null||event.availableQuantity===null){record('incomplete');continue}
  if(event.availableQuantity<rule.quantity){record('liquidity');continue}
  if(rule.side==='buy'?event.unitPrice>rule.limitPrice:event.unitPrice<rule.limitPrice){record('price');continue}
  if(lastAction!==null&&event.at-lastAction<rule.cooldownMs){record('cooldown');continue}
  while(times.length&&event.at-times[0]>=60_000)times.shift()
  if(times.length>=rule.maxActionsPerMinute){record('rate-limit');continue}
  if(totalQuantity+rule.quantity>rule.maxTotalQuantity){record('quantity-cap');continue}
  const gross=BigInt(event.unitPrice)*BigInt(rule.quantity),fee=(gross*BigInt(rule.feeBps)+9999n)/10000n
  const net=rule.side==='buy'?gross+fee:gross-fee,turnover=rule.side==='buy'?net:gross
  if(turnover>BigInt(rule.maxTotalGold-totalGold)){record('budget');continue}
  if(rule.side==='buy'){
   if(net>BigInt(gold)){record('balance');continue}
   if(quantity+rule.quantity>MAX_QUANTITY){record('capacity');continue}
   gold-=Number(net);quantity+=rule.quantity
  }else{
   if(quantity<rule.quantity){record('inventory');continue}
   if(net>BigInt(MAX_GOLD-gold)){record('capacity');continue}
   gold+=Number(net);quantity-=rule.quantity
  }
  totalGold+=Number(turnover);totalQuantity+=rule.quantity;lastAction=event.at;times.push(event.at)
  record('simulated',{gross:Number(gross),fee:Number(fee),net:Number(net)})
 }
 return Object.freeze({status:'simulated',gold,quantity,totalGold,totalQuantity,stopped,audit:Object.freeze(audit)})
}

export function makeSyntheticScenario(rule:SimulationRule,initial:Initial):SyntheticScenario{
 const q=(id:string,at:number,unitPrice:number,extra:Partial<Quote>={}):Quote=>({kind:'quote',id,at,observedAt:at,asset:rule.asset,currency:'gold',complete:true,unitPrice,availableQuantity:20,...extra})
 return {source:'synthetic',rule,initial,events:[
  q('q1',1000,120),q('q2',4000,90),q('q2',4500,90),q('q3',5000,85),
  q('q4',10000,95,{complete:false}),q('q5',70000,80,{observedAt:0}),q('q6',71000,110),
  q('q7',74000,75,{availableQuantity:1}),q('q8',78000,90),{kind:'stop',at:80000},q('q9',81000,90)
 ]}
}
