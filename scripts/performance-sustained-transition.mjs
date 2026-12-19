// Verification-only contract. Never serialize Electron process identities.
export const SUSTAINED_SAMPLE_COUNT=120
export const MAX_SUSTAINED_ATTEMPTS=121
export const MAX_TRANSITION_GAP_MS=2500 // same gap limit as production accounting
export const MAX_PROOF_ROWS=256
const metric=value=>Number.isFinite(value)&&value>=0
const gpu=row=>row.type==='GPU'&&row.bucket==='gpu'
const check=(condition,reason)=>{if(!condition)throw Error(reason)}
const distinct=rows=>new Map(rows.map(row=>[row.key,row]))
const sameClass=(a,b)=>a?.type===b.type&&a?.bucket===b.bucket

function completeSample(payload) {
  return payload.measurement?.coverage?.cpuComplete===true&&metric(payload.aggregate?.cpu)&&metric(payload.aggregate?.memoryBytes)
}

// Only the narrowly classified exception/recovery requires full attribution and
// detail coverage; preserve the original ordinary-sample acceptance predicate.
function strictSnapshot(payload,delta,complete) {
  const m=payload.measurement,c=m.coverage,rows=m.processes,d=m.detailCounts
  check(metric(payload.aggregate.cpu)&&metric(payload.aggregate.memoryBytes),'aggregate')
  check(delta>0&&delta<=MAX_TRANSITION_GAP_MS,'sample interval')
  check(m.state===(complete?'measured':'incomplete')&&m.gap===false&&m.truncated===false,'measurement state')
  check(c.complete===complete&&c.cpuComplete===complete&&c.processComplete===true&&c.accountComplete===true&&
    c.runningAccounts===4&&c.attributedAccounts===4&&c.rejectedRows===0&&c.duplicateRows===0,'coverage')
  check(Array.isArray(rows)&&rows.length>0&&rows.length<=MAX_PROOF_ROWS&&
    rows.length===c.validProcesses&&rows.length===d.processes&&d.accounts===4&&d.tabs===1,'detail coverage')
  check(rows.every(r=>typeof r.key==='string'&&r.key.length>0&&metric(r.memoryBytes)&&(r.cpu===null||metric(r.cpu))),'process detail')
  const byKey=distinct(rows)
  check(byKey.size===rows.length,'duplicate identity')
  const missing=rows.filter(r=>r.cpu===null)
  check(missing.length===(complete?0:1),'CPU availability')
  return {payload,delta,byKey,missing}
}

function beginTransition(previous,current) {
  const {byKey:before}=previous,{byKey:now,missing}=current
  const row=missing[0]
  check(gpu(row)&&!before.has(row.key)&&now.size===before.size+1,'new GPU identity')
  check([...before].every(([key,r])=>sameClass(now.get(key),r)),'other process transition')
  check([...before.values()].some(gpu)&&[...now.values()].some(r=>gpu(r)&&metric(r.cpu)),'measured GPU peer')
  const tokens=new Map([...now.keys()].map((key,i)=>[key,i+1]))
  return {key:row.key,tokens,before,now,proof:{before:sanitized(previous,tokens),observed:sanitized(current,tokens)}}
}

function sanitized(snapshot,tokens) {
  const {payload,delta,byKey}=snapshot,m=payload.measurement,c=m.coverage
  return {sequence:payload.sequence,monotonicDeltaMs:delta,state:m.state,gap:m.gap,truncated:m.truncated,
    coverage:{complete:c.complete,processComplete:c.processComplete,cpuComplete:c.cpuComplete,accountComplete:c.accountComplete,
      validProcesses:c.validProcesses,rejectedRows:c.rejectedRows,duplicateRows:c.duplicateRows,runningAccounts:c.runningAccounts,attributedAccounts:c.attributedAccounts},
    detailCounts:{processes:m.detailCounts.processes,accounts:m.detailCounts.accounts,tabs:m.detailCounts.tabs},
    rows:[...byKey.values()].map(r=>({token:tokens.get(r.key),type:r.type,bucket:r.bucket,cpuAvailable:metric(r.cpu),ramAvailable:metric(r.memoryBytes)}))}
}

function finishTransition(pending,recovery) {
  const {byKey:now}=recovery
  const row=now.get(pending.key)
  check(row&&gpu(row)&&metric(row.cpu)&&metric(row.memoryBytes),'same GPU not measured')
  check([...now].every(([key,r])=>sameClass(pending.now.get(key),r)),'new recovery identity')
  check([...pending.now].every(([key,r])=>now.has(key)||gpu(r)),'unrelated process removed')
  return {...pending.proof,recovery:sanitized(recovery,pending.tokens)}
}

export function createSustainedPhaseTracker(prime) {
  check(Number.isSafeInteger(prime?.sequence)&&prime.sequence>=1&&metric(prime?.monotonicMs),'Invalid sustained prime clock')
  let attempts=0,accepted=0,lastSequence=prime.sequence,lastClock=prime.monotonicMs,previous=null,pending=null,proof=null,failed=false
  const done=()=>accepted===SUSTAINED_SAMPLE_COUNT&&pending===null
  return {
    get done(){return done()},
    observe(payload) {
      check(!failed,'Sustained phase already failed')
      check(!done()&&attempts<MAX_SUSTAINED_ATTEMPTS,'Sustained attempt bound exceeded or phase complete')
      try {
        check(Number.isSafeInteger(payload.sequence)&&payload.sequence===lastSequence+1,'Invalid sustained sequence')
        const delta=payload.monotonicMs-lastClock
        check(metric(payload.monotonicMs)&&Number.isFinite(delta)&&delta>0,'Invalid sustained clock')
        lastSequence=payload.sequence;lastClock=payload.monotonicMs;attempts++
        const info={attempt:attempts,sequence:payload.sequence,monotonicDeltaMs:delta}
        if(pending) {
          try {
            check(completeSample(payload),'incomplete recovery')
            proof=finishTransition(pending,strictSnapshot(payload,delta,true))
          } catch(error) {throw Error('GPU recovery failed: '+error.message,{cause:error})}
          pending=null
        } else if(!completeSample(payload)) {
          try {
            check(!proof&&previous,'transition already used or missing complete predecessor')
            const before=strictSnapshot(previous.payload,previous.delta,true)
            pending=beginTransition(before,strictSnapshot(payload,delta,false))
          } catch(error) {throw Error('Incomplete benchmark process sample: '+error.message,{cause:error})}
          previous=null
          return {...info,kind:'gpu-transition'}
        }
        accepted++
        previous={payload,delta}
        return {...info,kind:'complete'}
      } catch(error) {
        failed=true
        throw error
      }
    },
    finish(){
      check(!failed&&done()&&attempts===SUSTAINED_SAMPLE_COUNT+(proof?1:0),'Incomplete sustained phase: expected 120 complete samples')
      return {attemptCount:attempts,transitionProof:proof}
    }
  }
}
