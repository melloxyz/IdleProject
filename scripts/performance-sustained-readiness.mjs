// Verification only: distinguish bounded startup readiness from timed samples.
import {MAX_TRANSITION_GAP_MS,MAX_PROOF_ROWS} from './performance-sustained-transition.mjs'
export const MAX_READINESS_ATTEMPTS=2
const metric=v=>Number.isFinite(v)&&v>=0
const integer=v=>Number.isSafeInteger(v)&&v>0
const processTypes=['Browser','Tab','Utility','Zygote','Sandbox helper','GPU','Pepper Plugin','Pepper Plugin Broker','Unknown']
const buckets=['main','shell','utility','gpu','account','shared','unattributed']
const check=(condition,reason)=>{if(!condition)throw Error('Invalid sustained readiness: '+reason)}
const sameClass=(a,b)=>a?.type===b.type&&a?.bucket===b.bucket
const auxiliary=r=>(r.type==='GPU'&&r.bucket==='gpu')||(r.type==='Utility'&&r.bucket==='utility')
const subset=(a,b)=>[...a].every(([key,r])=>sameClass(b.get(key),r))
const sameTopology=(a,b)=>a.size===b.size&&subset(a,b)
const checksOk=c=>c?.visibilityVerified===true&&c?.accountsVerified===true
const coverageFields=['complete','processComplete','cpuComplete','accountComplete','validProcesses','rejectedRows','duplicateRows','runningAccounts','attributedAccounts']
const countFields=['processes','accounts','tabs']
const select=(obj,fields)=>Object.fromEntries(fields.map(f=>[f,obj?.[f]]))

function validate(payload,prime,delta){
 const m=payload?.measurement,c=m?.coverage,d=m?.detailCounts,rows=m?.processes,aggregate=payload?.aggregate
 check(integer(payload?.sequence)&&metric(payload?.monotonicMs),'clock')
 check(prime?delta===null:metric(delta)&&delta>0&&delta<=MAX_TRANSITION_GAP_MS,'sample interval')
 check(m?.truncated===false&&typeof m.gap==='boolean'&&(prime||m.gap===false),'gap or truncation')
 check(c?.processComplete===true&&c.accountComplete===true&&c.runningAccounts===4&&c.attributedAccounts===4&&c.rejectedRows===0&&c.duplicateRows===0,'coverage')
 check(Array.isArray(rows)&&rows.length>0&&rows.length<=MAX_PROOF_ROWS&&rows.length===c.validProcesses&&rows.length===d?.processes&&d.accounts===4&&d.tabs===1,'detail coverage')
 check(metric(aggregate?.memoryBytes)&&rows.every(r=>r&&typeof r.key==='string'&&r.key.length>0&&processTypes.includes(r.type)&&buckets.includes(r.bucket)&&metric(r.memoryBytes)&&(r.cpu===null||metric(r.cpu))),'process or aggregate detail')
 const byKey=new Map(rows.map(r=>[r.key,r]))
 check(byKey.size===rows.length,'duplicate identity')
 const missing=rows.filter(r=>r.cpu===null),complete=missing.length===0
 check(c.complete===complete&&c.cpuComplete===complete,'CPU coverage')
 check(missing.length===rows.length?aggregate.cpu===null:metric(aggregate.cpu),'aggregate CPU availability')
 if(m.state==='warmup')check(prime&&missing.length===rows.length,'global warmup')
 else check(m.state===(complete?'measured':'incomplete')&&m.gap===false,'measurement state')
 return {payload,byKey,missing,complete,delta}
}

function anonymousSnapshot(valid,tokens){
 const {payload,delta,byKey}=valid,m=payload.measurement
 return {sequence:payload.sequence,monotonicDeltaMs:delta,state:m.state,gap:m.gap,truncated:m.truncated,
  coverage:select(m.coverage,coverageFields),detailCounts:select(m.detailCounts,countFields),
  aggregateCpuAvailable:metric(payload.aggregate.cpu),workingSetMiB:payload.aggregate.memoryBytes/1048576,
  rows:[...byKey.values()].map(r=>{
   if(!tokens.has(r.key))tokens.set(r.key,tokens.size+1)
   return {token:tokens.get(r.key),type:r.type,bucket:r.bucket,cpuAvailable:metric(r.cpu),ramAvailable:true}
  })}
}

export function createSustainedReadiness(prime,checks){
 check(checksOk(checks),'prime visibility or account checks')
 let previous=validate(prime,true,null)
 const tokens=new Map(),primeRecord={...checksRecord(checks),snapshot:anonymousSnapshot(previous,tokens)}
 const observations=[]
 let classification=null,failed=false
 return{
  get done(){return classification!==null},
  observe(payload,timing){
   check(!failed,'already failed')
   check(!classification&&observations.length<MAX_READINESS_ATTEMPTS,'attempt bound or already complete')
   try{
    check(checksOk(timing)&&metric(timing.delayMs)&&metric(timing.checkMs),'visibility, account or timing checks')
    check(payload?.sequence===previous.payload.sequence+1,'sequence')
    const delta=payload.monotonicMs-previous.payload.monotonicMs,current=validate(payload,false,delta)
    if(observations.length===0){
     if(current.complete){
      check(sameTopology(previous.byKey,current.byKey),'unexpected identity change')
      classification='immediate-ready'
     }else{
      const r=current.missing[0]
      check(current.missing.length===1&&auxiliary(r)&&!previous.byKey.has(r.key)&&
       current.byKey.size===previous.byKey.size+1&&subset(previous.byKey,current.byKey),'not one new auxiliary identity')
     }
    }else{
     check(current.complete&&sameTopology(previous.byKey,current.byKey),'auxiliary recovery failed')
     classification='one-auxiliary-startup-recovered'
    }
    const attempt=observations.length+1
    observations.push({attempt,...checksRecord(timing),delayMs:timing.delayMs,checkMs:timing.checkMs,snapshot:anonymousSnapshot(current,tokens)})
    previous=current
   }catch(error){failed=true;throw error}
  },
  finish(){
   check(!failed&&classification,'not ready')
   const elapsedMs=observations.reduce((total,o)=>total+o.snapshot.monotonicDeltaMs,0)
   check(elapsedMs<=MAX_READINESS_ATTEMPTS*MAX_TRANSITION_GAP_MS,'duration')
   return {classification,attemptCount:observations.length,elapsedMs,prime:primeRecord,observations}
  }
 }
}
function checksRecord(c){return {visibilityVerified:c.visibilityVerified,accountsVerified:c.accountsVerified}}

// Best-effort bounded evidence for failed observations; never stringify raw
// payloads, identities or arbitrary strings. No additional metrics collection.
export function readinessFailureEvidence({phase,stage,attempt,prime,previous,current}){
 const tokens=new Map()
 const number=v=>metric(v)?v:null
 const flag=v=>typeof v==='boolean'?v:null
 const status=v=>v===null?'unavailable':metric(v)?'measured':'invalid'
 const snapshot=p=>{
  if(!p)return null
  const m=p.measurement,c=m?.coverage,d=m?.detailCounts,rows=m?.processes
  return {sequence:number(p.sequence),monotonicMs:number(p.monotonicMs),state:['warmup','measured','incomplete','unavailable'].includes(m?.state)?m.state:'unrecognized',
   gap:flag(m?.gap),truncated:flag(m?.truncated),
   coverage:Object.fromEntries(coverageFields.map(f=>[f,f==='complete'||f.endsWith('Complete')?flag(c?.[f]):number(c?.[f])])),
   detailCounts:Object.fromEntries(countFields.map(f=>[f,number(d?.[f])])),
   aggregateCpuStatus:status(p.aggregate?.cpu),aggregateRamStatus:status(p.aggregate?.memoryBytes),
   observedRows:Array.isArray(rows)?rows.length:null,
   rows:Array.isArray(rows)?rows.slice(0,MAX_PROOF_ROWS).map(r=>{
    const key=typeof r?.key==='string'&&r.key.length>0?r.key:null
    if(key!==null&&!tokens.has(key))tokens.set(key,tokens.size+1)
    return {token:key===null?null:tokens.get(key),type:processTypes.includes(r?.type)?r.type:'unrecognized',
     bucket:buckets.includes(r?.bucket)?r.bucket:'unrecognized',cpuAvailable:metric(r?.cpu),ramAvailable:metric(r?.memoryBytes),
     cpuStatus:status(r?.cpu),ramStatus:status(r?.memoryBytes)}
   }):[]}
 }
 return {phase:['visible','hidden'].includes(phase)?phase:'unrecognized',
  stage:['prime','readiness-check','readiness','timed'].includes(stage)?stage:'unrecognized',attempt:number(attempt),
  monotonicDeltaMs:previous&&current&&metric(previous.monotonicMs)&&metric(current.monotonicMs)?current.monotonicMs-previous.monotonicMs:null,
  prime:snapshot(prime),previous:snapshot(previous),current:snapshot(current)}
}
