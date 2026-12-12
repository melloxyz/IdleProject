import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {expectedArtifacts, verifyArtifactEvidence, verifySourceEvidence} from './artifact-security-gate.mjs'

const version='0.4.34', sha='a'.repeat(40)
const checks=['launch','isolation','restart','remove-session','privacy','inspector-denied','upgrade','removed-session-transition','revocation-retained']
const targets=['win-setup','win-portable','linux-appimage','mac-x64','mac-arm64']
const names=['IdleProject-0.4.34-setup-x64.exe','IdleProject-0.4.34-portable-x64.exe','IdleProject-0.4.34-linux-x86_64.AppImage','IdleProject-0.4.34-mac-x64.dmg','IdleProject-0.4.34-mac-arm64.dmg']
const hashes=names.map(n=>createHash('sha256').update(n).digest('hex'))
const manifest=new Map(names.map((n,i)=>[n,hashes[i]]))
const priorVersion='0.4.33',priorSha='b'.repeat(40)
const priorNames=names.map(n=>n.replace(version,priorVersion))
const priorHashes=priorNames.map(n=>createHash('sha256').update(n).digest('hex'))
const baseline={version:priorVersion,sha:priorSha,manifest:new Map(priorNames.map((n,i)=>[n,priorHashes[i]]))}
const reports=()=>targets.map((target,i)=>({schemaVersion:1,suite:'artifact-security',clean:true,status:'pass',target,version,commit:sha,name:names[i],sha256:hashes[i],upgradeFrom:{version:priorVersion,commit:priorSha,name:priorNames[i],sha256:priorHashes[i]},platform:i<2?'win32':i===2?'linux':'darwin',arch:i===4?'arm64':'x64',checks:checks.map(id=>({id,status:'pass'}))}))
test('exact distribution targets and complete evidence pass',()=>{
  assert.deepEqual(Object.values(expectedArtifacts(version)).map(x=>x.name),names)
  assert.equal(verifyArtifactEvidence({version,sha,manifest,baseline,reports:reports()}),true)
})
test('reject missing duplicate unexpected and failed evidence',()=>{
  for(const r of [reports().slice(1),[...reports(),reports()[0]],reports().map((r,i)=>i===0?{...r,target:'unknown'}:r),reports().map((r,i)=>i===0?{...r,checks:r.checks.map((c,j)=>j===0?{...c,status:'not-run'}:c)}:r)])assert.throws(()=>verifyArtifactEvidence({version,sha,manifest,baseline,reports:r}))
})
test('reject stale commit, mismatched bytes, architecture and malformed check sets',()=>{
  for(const patch of [{commit:'b'.repeat(40)},{sha256:'f'.repeat(64)},{arch:'arm64'},{name:names[1]},{version:'0.4.33'},{checks:checks.slice(1).map(id=>({id,status:'pass'}))},{checks:checks.map(()=>({id:checks[0],status:'pass'}))}]){
    const r=reports();r[0]={...r[0],...patch};assert.throws(()=>verifyArtifactEvidence({version,sha,manifest,baseline,reports:r}))
  }
  assert.throws(()=>verifyArtifactEvidence({version,sha,manifest:new Map(),baseline,reports:reports()}))
})
test('source aggregate requires exact successful Windows and Linux executions',()=>{
  const r=['win32','linux'].map(platform=>({schemaVersion:1,suite:'source-security',platform,arch:'x64',commit:sha,version,status:'pass',clean:true,privacyChecks:16,revocationBoundaries:2}))
  assert.equal(verifySourceEvidence({version,sha,reports:r}),true)
  for(const bad of [r.slice(1),[r[0],r[0]],[r[0],{...r[1],status:'skipped'}],[r[0],{...r[1],commit:'b'.repeat(40)}]])assert.throws(()=>verifySourceEvidence({version,sha,reports:bad}))
})

test('source aggregate cannot promote dirty or partial native reports',()=>{
  const r=['win32','linux'].map(platform=>({schemaVersion:1,suite:'source-security',platform,arch:'x64',commit:sha,version,status:'pass',clean:true,privacyChecks:16,revocationBoundaries:2}))
  assert.equal(verifySourceEvidence({version,sha,reports:r}),true)
  for(const patch of [{clean:false},{privacyChecks:15},{revocationBoundaries:1},{status:'local-pass'},{clean:undefined}])assert.throws(()=>verifySourceEvidence({version,sha,reports:[r[0],{...r[1],...patch}]}))
})

test('distribution gate binds each upgrade to the exact attested previous inventory and rejects same-version restart',()=>{
  const previousVersion='0.4.33',previousSha='b'.repeat(40)
  const previousNames=names.map(n=>n.replace(version,previousVersion))
  const previousHashes=previousNames.map(n=>createHash('sha256').update(n).digest('hex'))
  const previousManifest=new Map(previousNames.map((n,i)=>[n,previousHashes[i]]))
  const baseline={version:previousVersion,sha:previousSha,manifest:previousManifest}
  const r=reports().map((report,i)=>({...report,upgradeFrom:{version:previousVersion,commit:previousSha,name:previousNames[i],sha256:previousHashes[i]}}))
  const args={version,sha,manifest,reports:r,baseline}
  assert.equal(verifyArtifactEvidence(args),true)
  for(const patch of [{version},{commit:sha},{name:previousNames[1]},{sha256:'f'.repeat(64)}])assert.throws(()=>verifyArtifactEvidence({...args,reports:r.map((report,i)=>i===0?{...report,upgradeFrom:{...report.upgradeFrom,...patch}}:report)}))
  assert.throws(()=>verifyArtifactEvidence({...args,baseline:undefined}))
  assert.throws(()=>verifyArtifactEvidence({...args,baseline:{...baseline,manifest:new Map()}}))
  assert.throws(()=>verifyArtifactEvidence({...args,reports:r.map((report,i)=>i===0?{...report,upgradeFrom:undefined}:report)}))
})

test('publication requires App Security / Electron on the exact successful main CI run',async()=>{
  const {requiredMainChecks,verifyJobs}=await import('./release-gate.mjs')
  assert.ok(requiredMainChecks['ci.yml'].includes('App Security / Electron'))
  const jobs=requiredMainChecks['ci.yml'].map(name=>({name,status:'completed',conclusion:'success'}))
  assert.doesNotThrow(()=>verifyJobs('ci.yml',requiredMainChecks['ci.yml'],jobs))
  assert.throws(()=>verifyJobs('ci.yml',requiredMainChecks['ci.yml'],jobs.filter(j=>j.name!=='App Security / Electron')))
  assert.throws(()=>verifyJobs('ci.yml',requiredMainChecks['ci.yml'],jobs.map(j=>j.name==='App Security / Electron'?{...j,conclusion:'skipped'}:j)))
})

test('full distribution gate rejects local-only evidence and same-version removal substituted for transition removal',()=>{
 const args={version,sha,manifest,baseline,reports:reports()}
 for(const patch of [{clean:false},{clean:undefined},{status:'local-pass'},{status:undefined},{checks:checks.filter(id=>id!=='removed-session-transition').map(id=>({id,status:'pass'}))}])assert.throws(()=>verifyArtifactEvidence({...args,reports:[{...args.reports[0],...patch},...args.reports.slice(1)]}))
})
