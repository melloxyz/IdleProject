import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parsePrivacyEvidence,parseRevocationEvidence,makeSourceReport} from './source-security-evidence.mjs'
const version='0.4.34',commit='a'.repeat(40)
const identity={version,commit,platform:'win32',arch:'x64',clean:true}
const privacy={schemaVersion:1,suite:'account-privacy-contracts',version,platform:'win32',arch:'x64',electronVersion:'45.6.0',packaged:false,durationMs:50,ok:true,provider:{available:true,legacyBackend:'not-applicable',assurance:'platform-available'},checks:Array.from({length:16},(_,i)=>({id:'PRIV-'+String(i+1).padStart(2,'0'),status:'pass'}))}
const rev=['AS3 revocation process interruption before registry replacement PASS','AS3 revocation process interruption after registry replacement PASS','AS3 revocation restart: 2/2 interruption boundaries, neighbor and explicit re-consent PASS'].join('\n')
const stream=r=>JSON.stringify(r)
test('source evidence accepts one exact real report plus both revocation boundaries',()=>{
  const p=parsePrivacyEvidence(stream(privacy),identity,false)
  const r=parseRevocationEvidence(rev)
  const report=makeSourceReport(identity,p,r)
  assert.equal(report.status,'pass')
  assert.equal(report.privacyChecks,16)
  assert.equal(report.revocationBoundaries,2)
})
test('privacy evidence rejects missing duplicate stale incomplete or packaged results',()=>{
  for(const output of ['',stream(privacy)+'\n'+stream(privacy),...[
    {ok:false},{packaged:true},{version:'0.4.33'},{arch:'arm64'},{platform:'linux'},{durationMs:-1},{checks:privacy.checks.slice(1)},{checks:privacy.checks.map(()=>privacy.checks[0])},{checks:privacy.checks.map((c,i)=>i===0?{...c,status:'not-run'}:c)},{provider:{available:true,assurance:'unknown',legacyBackend:'not-applicable'}}
  ].map(p=>stream({...privacy,...p}))])assert.throws(()=>parsePrivacyEvidence(output,identity,false))
})
test('revocation proof requires both distinct boundaries exactly once',()=>{
  for(const out of ['',rev.split('\n').slice(1).join('\n'),rev+'\n'+rev,rev.replace('before','after')])assert.throws(()=>parseRevocationEvidence(out))
})
test('dirty worktree produces local-only report, never a hosted pass',()=>{
  const r=makeSourceReport({...identity,clean:false},parsePrivacyEvidence(stream(privacy),identity,false),parseRevocationEvidence(rev))
  assert.equal(r.status,'local-pass')
})

test('failed native run exposes only allowlisted categories, never raw subprocess diagnostics',async()=>{
  const {classifySecurityFailure}=await import('./source-security-evidence.mjs')
  assert.equal(classifySecurityFailure('Error: Electron smoke exit: 1; isolation; stage=ui\nsecret'), 'isolation:ui')
  assert.equal(classifySecurityFailure('Error: Electron smoke exit: 1; privacy-assertion; stage=storage-read-2; check=state-indexed-db'), 'privacy-assertion')
  assert.equal(classifySecurityFailure('Error: Recovery phase check failed (exit 1); arbitrary-secret'), 'privacy-restart:check')
  assert.equal(classifySecurityFailure('Error: arbitrary-secret'), 'unclassified')
})

test('outer runner preserves only recognized UI diagnostic labels',async()=>{
  const {classifySecurityFailure}=await import('./source-security-evidence.mjs')
  assert.equal(classifySecurityFailure('Error: Electron smoke exit: 1; isolation; stage=ui; check=rmt-sprites\nsecret'),'isolation:ui:rmt-sprites')
  assert.equal(classifySecurityFailure('Error: Electron smoke exit: 1; isolation; stage=ui; check=arbitrary-private-value\nsecret'),'isolation:ui')
})
